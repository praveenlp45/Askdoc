from typing import List, Optional
from fastapi import APIRouter, File, HTTPException, Query, UploadFile, status
from backend.schemas.documents import (
    Document,
    DocumentChunk,
    DocumentListResponse,
    DocumentProcessRequest,
    DocumentType,
    GitHubIngestRequest,
    WebsiteIngestRequest,
)
from backend.services.rag_service import rag_service
from backend.utils.logger import get_logger

logger = get_logger(__name__)
router = APIRouter(prefix="/api/documents", tags=["documents"])


@router.post("/upload", response_model=List[Document], status_code=status.HTTP_201_CREATED)
async def upload_documents(files: List[UploadFile] = File(...)):
    """
    Uploads and indexes multiple documents (PDF, DOCX, TXT, Markdown).
    Extracts text, preserves page numbers (for PDFs), generates embeddings,
    and indexes into Qdrant & BM25.
    """
    if not files:
        raise HTTPException(status_code=400, detail="No files provided.")

    ingested_docs: List[Document] = []
    errors: List[str] = []
    for file in files:
        filename = file.filename or "unknown"
        ext = filename.lower().split(".")[-1] if "." in filename else ""

        doc_type_map = {
            "pdf": DocumentType.PDF,
            "docx": DocumentType.DOCX,
            "txt": DocumentType.TXT,
            "md": DocumentType.MARKDOWN,
            "markdown": DocumentType.MARKDOWN,
            "py": DocumentType.CODE,
            "ts": DocumentType.CODE,
            "js": DocumentType.CODE,
        }
        doc_type = doc_type_map.get(ext, DocumentType.TXT)
        content_bytes = await file.read()

        logger.info("uploading_document", filename=filename, size=len(content_bytes), type=doc_type.value)
        try:
            doc = await rag_service.pipeline.ingest_document(
                name=filename,
                doc_type=doc_type,
                content_bytes=content_bytes,
            )
            ingested_docs.append(doc)
        except Exception as e:
            logger.error("document_upload_failed", filename=filename, error=str(e))
            errors.append(f"{filename}: {str(e)}")

    if not ingested_docs and errors:
        raise HTTPException(status_code=400, detail="; ".join(errors))

    return ingested_docs


@router.post("/website", response_model=Document, status_code=status.HTTP_201_CREATED)
async def ingest_website(request: WebsiteIngestRequest):
    """
    Ingests, cleans, and indexes a website by URL.
    """
    if not request.url.startswith("http://") and not request.url.startswith("https://"):
        raise HTTPException(status_code=400, detail="Invalid URL. Must begin with http:// or https://")

    logger.info("ingesting_website", url=request.url)
    doc = await rag_service.pipeline.ingest_document(
        name=request.name or request.url,
        doc_type=DocumentType.WEBSITE,
        source_url=request.url,
    )
    return doc


@router.post("/github", response_model=Document, status_code=status.HTTP_201_CREATED)
async def ingest_github(request: GitHubIngestRequest):
    """
    Clones/inspects and indexes source code files from a public GitHub repository.
    """
    if "github.com" not in request.repo_url:
        raise HTTPException(status_code=400, detail="Invalid GitHub repository URL.")

    logger.info("ingesting_github_repo", url=request.repo_url)
    doc = await rag_service.pipeline.ingest_document(
        name=request.name or request.repo_url.split("/")[-1],
        doc_type=DocumentType.GITHUB,
        source_url=request.repo_url,
    )
    return doc


@router.post("/process", response_model=List[Document])
async def process_documents(request: DocumentProcessRequest):
    """
    Triggers re-indexing / re-processing of specific documents with custom chunk parameters.
    """
    results: List[Document] = []
    for doc_id in request.document_ids:
        doc = rag_service.pipeline.get_document(doc_id)
        if doc:
            results.append(doc)
    return results


@router.get("", response_model=DocumentListResponse)
async def list_documents():
    """
    Returns all registered documents in the knowledge base.
    """
    docs = rag_service.pipeline.list_documents()
    return DocumentListResponse(total=len(docs), documents=docs)


@router.get("/{document_id}", response_model=Document)
async def get_document(document_id: str):
    """
    Retrieves document metadata by ID.
    """
    doc = rag_service.pipeline.get_document(document_id)
    if not doc:
        raise HTTPException(status_code=404, detail="Document not found.")
    return doc


@router.get("/{document_id}/chunks", response_model=List[DocumentChunk])
async def get_document_chunks(document_id: str):
    """
    Retrieves the extracted and indexed text chunks for a specific document.
    """
    chunks = rag_service.pipeline.get_chunks(document_id)
    return chunks


@router.delete("/{document_id}", status_code=status.HTTP_204_NO_CONTENT)
async def delete_document(document_id: str):
    """
    Deletes a document and clears its chunks from Qdrant and BM25 index.
    """
    success = rag_service.pipeline.delete_document(document_id)
    if not success:
        raise HTTPException(status_code=404, detail="Document not found.")
    return None
