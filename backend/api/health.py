from fastapi import APIRouter
from backend.services.rag_service import rag_service
from backend.utils.config import settings

router = APIRouter(prefix="/api/health", tags=["health"])


@router.get("")
async def health_check():
    """
    Health check endpoint reporting vector store status,
    registered documents count, and active models.
    """
    doc_count = len(rag_service.pipeline.documents)
    total_chunks = sum(len(chunks) for chunks in rag_service.pipeline.chunks_by_doc.values())
    has_api_key = bool(settings.GEMINI_API_KEY)

    return {
        "status": "healthy",
        "service": "Synthetix Intelligence Agentic RAG",
        "version": "1.0.0",
        "documents_indexed": doc_count,
        "total_chunks": total_chunks,
        "gemini_api_key_configured": has_api_key,
        "models": {
            "generation": settings.GEMINI_MODEL,
            "embeddings": settings.GEMINI_EMBEDDING_MODEL,
        },
        "vector_store": {
            "type": "Qdrant",
            "collection": settings.QDRANT_COLLECTION,
            "mode": "remote" if settings.QDRANT_URL else "local_disk",
        },
    }
