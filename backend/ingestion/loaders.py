import io
import os
import re
from typing import Dict, List, Optional, Tuple
import httpx
from bs4 import BeautifulSoup
import markdownify
from backend.ingestion.chunker import TextChunker
from backend.schemas.documents import DocumentChunk, DocumentType
from backend.utils.logger import get_logger

logger = get_logger(__name__)


class DocumentLoaders:
    """
    Multi-source document loader supporting PDF, DOCX, TXT, Markdown,
    live Web pages, and GitHub repositories.
    """

    def __init__(self, chunk_size: int = 600, chunk_overlap: int = 120):
        self.chunker = TextChunker(chunk_size=chunk_size, chunk_overlap=chunk_overlap)

    def load_pdf(self, file_bytes: bytes, filename: str, doc_id: str) -> List[DocumentChunk]:
        """
        Extracts text from a PDF file page-by-page preserving page numbers.
        Detects encrypted PDFs and scanned / non-selectable image PDFs.
        """
        all_chunks: List[DocumentChunk] = []
        try:
            import pypdf
            reader = pypdf.PdfReader(io.BytesIO(file_bytes))
            if reader.is_encrypted:
                try:
                    reader.decrypt("")
                except Exception:
                    raise ValueError(f"PDF '{filename}' is encrypted or password-protected and cannot be processed.")

            total_pages = len(reader.pages)
            logger.info("loading_pdf", filename=filename, total_pages=total_pages)

            if total_pages == 0:
                raise ValueError(f"PDF '{filename}' has no pages.")

            total_extracted_chars = 0
            for page_idx, page in enumerate(reader.pages):
                page_num = page_idx + 1
                page_text = page.extract_text() or ""
                stripped_text = page_text.strip()
                total_extracted_chars += len(stripped_text)
                if not stripped_text:
                    continue

                page_chunks = self.chunker.chunk_text(
                    text=stripped_text,
                    doc_id=doc_id,
                    doc_name=filename,
                    doc_type=DocumentType.PDF,
                    page_number=page_num,
                    section_title=f"Page {page_num}",
                )
                all_chunks.extend(page_chunks)

            # Check if this is a scanned/image-only PDF with no extractable text
            if total_pages > 0 and total_extracted_chars < 20:
                raise ValueError(
                    f"PDF '{filename}' appears to be a scanned or image-only document with no selectable text. "
                    "AskDoc requires a text-based PDF or an OCR-processed document."
                )

        except ValueError:
            raise
        except Exception as e:
            logger.error("pdf_extraction_error", filename=filename, error=str(e))
            raise RuntimeError(f"Failed to process PDF {filename}: {e}")

        return all_chunks

    def load_docx(self, file_bytes: bytes, filename: str, doc_id: str) -> List[DocumentChunk]:
        """
        Extracts text, headings, and tables from a DOCX file.
        """
        try:
            import docx
            doc = docx.Document(io.BytesIO(file_bytes))
            full_text_blocks: List[str] = []

            for para in doc.paragraphs:
                text = para.text.strip()
                if text:
                    full_text_blocks.append(text)

            # Also extract tables
            for table in doc.tables:
                for row in table.rows:
                    row_data = [cell.text.strip() for cell in row.cells if cell.text.strip()]
                    if row_data:
                        full_text_blocks.append(" | ".join(row_data))

            combined_text = "\n\n".join(full_text_blocks)
            return self.chunker.chunk_text(
                text=combined_text,
                doc_id=doc_id,
                doc_name=filename,
                doc_type=DocumentType.DOCX,
            )
        except Exception as e:
            logger.error("docx_extraction_error", filename=filename, error=str(e))
            raise RuntimeError(f"Failed to process DOCX {filename}: {e}")

    def load_text(self, text_content: str, filename: str, doc_id: str, doc_type: DocumentType = DocumentType.TXT) -> List[DocumentChunk]:
        """
        Loads and chunks raw plain text or Markdown.
        """
        return self.chunker.chunk_text(
            text=text_content,
            doc_id=doc_id,
            doc_name=filename,
            doc_type=doc_type,
        )

    async def load_website(self, url: str, doc_id: str, custom_name: Optional[str] = None) -> Tuple[List[DocumentChunk], Dict]:
        """
        Fetches web page, converts HTML to clean markdown, and chunks content.
        """
        headers = {
            "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36 SynthetixRAG/1.0"
        }
        async with httpx.AsyncClient(follow_redirects=True, timeout=20.0) as client:
            resp = await client.get(url, headers=headers)
            resp.raise_for_status()
            html = resp.text

        soup = BeautifulSoup(html, "html.parser")
        # Remove script, style, nav, footer tags
        for tag in soup(["script", "style", "nav", "footer", "noscript", "svg"]):
            tag.decompose()

        page_title = custom_name or (soup.title.string.strip() if soup.title and soup.title.string else url)
        # Convert main content or body to markdown
        main_content = soup.find("main") or soup.find("article") or soup.find("body") or soup
        md_text = markdownify.markdownify(str(main_content), heading_style="ATX")

        chunks = self.chunker.chunk_text(
            text=md_text,
            doc_id=doc_id,
            doc_name=page_title,
            doc_type=DocumentType.WEBSITE,
            section_title=page_title,
        )

        metadata = {
            "url": url,
            "title": page_title,
            "status_code": resp.status_code,
            "chunk_count": len(chunks),
        }
        return chunks, metadata

    async def load_github_repository(
        self,
        repo_url: str,
        doc_id: str,
        branch: str = "main",
        extensions: Optional[List[str]] = None,
        max_files: int = 30,
    ) -> Tuple[List[DocumentChunk], Dict]:
        """
        Ingests a GitHub repository via public raw / API or zipball.
        Extracts supported code files, chunks them preserving file paths.
        """
        if extensions is None:
            extensions = [".py", ".ts", ".tsx", ".js", ".jsx", ".md", ".json"]

        # Parse owner and repo
        match = re.search(r"github\.com/([^/]+)/([^/]+)", repo_url)
        if not match:
            raise ValueError(f"Invalid GitHub URL: {repo_url}. Expected https://github.com/owner/repo")

        owner, repo_name = match.group(1), match.group(2).removesuffix(".git")
        api_url = f"https://api.github.com/repos/{owner}/{repo_name}/git/trees/{branch}?recursive=1"

        chunks: List[DocumentChunk] = []
        files_indexed = 0

        async with httpx.AsyncClient(follow_redirects=True, timeout=30.0) as client:
            resp = await client.get(api_url, headers={"User-Agent": "Synthetix-RAG-Agent"})
            if resp.status_code == 404:
                # Try 'master' branch fallback
                api_url = f"https://api.github.com/repos/{owner}/{repo_name}/git/trees/master?recursive=1"
                resp = await client.get(api_url, headers={"User-Agent": "Synthetix-RAG-Agent"})
                branch = "master"

            if resp.status_code != 200:
                raise RuntimeError(f"GitHub API error ({resp.status_code}): {resp.text}")

            tree_data = resp.json().get("tree", [])
            for item in tree_data:
                if item.get("type") != "blob":
                    continue
                path = item.get("path", "")
                if not any(path.endswith(ext) for ext in extensions):
                    continue

                if files_indexed >= max_files:
                    break

                # Fetch raw content
                raw_url = f"https://raw.githubusercontent.com/{owner}/{repo_name}/{branch}/{path}"
                file_resp = await client.get(raw_url)
                if file_resp.status_code == 200:
                    code_text = file_resp.text
                    file_chunks = self.chunker.chunk_text(
                        text=f"### File: {path}\n```\n{code_text}\n```",
                        doc_id=doc_id,
                        doc_name=f"{repo_name}/{path}",
                        doc_type=DocumentType.GITHUB,
                        section_title=path,
                    )
                    chunks.extend(file_chunks)
                    files_indexed += 1

        metadata = {
            "repo_url": repo_url,
            "owner": owner,
            "repo_name": repo_name,
            "branch": branch,
            "files_indexed": files_indexed,
            "chunk_count": len(chunks),
        }
        return chunks, metadata
