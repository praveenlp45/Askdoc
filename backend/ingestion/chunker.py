import re
import uuid
from typing import List, Optional
from backend.schemas.documents import DocumentChunk, DocumentType


class TextChunker:
    """
    Intelligent text cleaner and paragraph-aware sliding window chunker.
    Preserves document structure, page metadata, and section boundaries.
    """

    def __init__(self, chunk_size: int = 600, chunk_overlap: int = 120):
        self.chunk_size = chunk_size
        self.chunk_overlap = chunk_overlap

    @staticmethod
    def clean_text(text: str) -> str:
        """
        Cleans extracted text: removes excessive whitespace, normalizing newlines
        and control characters while preserving Markdown headers and lists.
        """
        if not text:
            return ""
        # Replace carriage returns
        text = text.replace("\r\n", "\n").replace("\r", "\n")
        # Collapse 3+ newlines to 2
        text = re.sub(r"\n{3,}", "\n\n", text)
        # Collapse multiple spaces or tabs
        text = re.sub(r"[ \t]+", " ", text)
        return text.strip()

    def chunk_text(
        self,
        text: str,
        doc_id: str,
        doc_name: str,
        doc_type: DocumentType,
        page_number: Optional[int] = None,
        section_title: Optional[str] = None,
    ) -> List[DocumentChunk]:
        """
        Chunks text into semantic blocks respecting paragraph breaks and sentence ends.
        """
        cleaned = self.clean_text(text)
        if not cleaned:
            return []

        # Split into natural paragraphs first
        paragraphs = cleaned.split("\n\n")
        chunks: List[DocumentChunk] = []
        current_text = ""

        for para in paragraphs:
            para = para.strip()
            if not para:
                continue

            # If adding this paragraph exceeds chunk size, flush current chunk
            if len(current_text) + len(para) + 2 > self.chunk_size:
                if current_text:
                    chunks.append(
                        self._create_chunk(
                            text=current_text.strip(),
                            doc_id=doc_id,
                            doc_name=doc_name,
                            doc_type=doc_type,
                            page_number=page_number,
                            section_title=section_title,
                        )
                    )
                    # Handle sliding overlap from previous text
                    overlap_chars = current_text[-self.chunk_overlap :] if len(current_text) > self.chunk_overlap else ""
                    current_text = overlap_chars + "\n\n" + para if overlap_chars else para
                else:
                    # Single paragraph is larger than chunk_size, split by sentences or hard limit
                    sub_chunks = self._split_long_paragraph(para)
                    for sub in sub_chunks:
                        chunks.append(
                            self._create_chunk(
                                text=sub,
                                doc_id=doc_id,
                                doc_name=doc_name,
                                doc_type=doc_type,
                                page_number=page_number,
                                section_title=section_title,
                            )
                        )
                    current_text = ""
            else:
                if current_text:
                    current_text += "\n\n" + para
                else:
                    current_text = para

        if current_text.strip():
            chunks.append(
                self._create_chunk(
                    text=current_text.strip(),
                    doc_id=doc_id,
                    doc_name=doc_name,
                    doc_type=doc_type,
                    page_number=page_number,
                    section_title=section_title,
                )
            )

        return chunks

    def _split_long_paragraph(self, paragraph: str) -> List[str]:
        """Splits a single long paragraph into sub-chunks at sentence boundaries."""
        sentences = re.split(r"(?<=[.?!])\s+", paragraph)
        chunks: List[str] = []
        buffer = ""

        for sentence in sentences:
            if len(buffer) + len(sentence) + 1 > self.chunk_size and buffer:
                chunks.append(buffer.strip())
                buffer = sentence
            else:
                buffer = f"{buffer} {sentence}".strip() if buffer else sentence

        if buffer.strip():
            chunks.append(buffer.strip())

        return chunks

    def _create_chunk(
        self,
        text: str,
        doc_id: str,
        doc_name: str,
        doc_type: DocumentType,
        page_number: Optional[int],
        section_title: Optional[str],
    ) -> DocumentChunk:
        # Rough token approximation: ~4 characters per token
        approx_tokens = max(1, len(text) // 4)
        return DocumentChunk(
            chunk_id=str(uuid.uuid4()),
            doc_id=doc_id,
            doc_name=doc_name,
            doc_type=doc_type,
            text=text,
            page_number=page_number,
            section_title=section_title,
            token_count=approx_tokens,
            metadata={
                "char_length": len(text),
                "has_code": "```" in text or "def " in text or "function" in text,
            },
        )
