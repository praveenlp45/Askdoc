import os
import uuid
from typing import Any, Dict, List, Optional
from qdrant_client import QdrantClient
from qdrant_client.http import models as qmodels
from backend.schemas.documents import DocumentChunk, DocumentType
from backend.utils.config import settings
from backend.utils.logger import get_logger

logger = get_logger(__name__)


class QdrantStore:
    """
    Qdrant vector database wrapper supporting both local embedded storage
    and remote hosted Qdrant instances.
    """

    def __init__(
        self,
        collection_name: Optional[str] = None,
        vector_size: int = 768,
        url: Optional[str] = None,
        api_key: Optional[str] = None,
        path: Optional[str] = None,
    ):
        self.collection_name = collection_name or settings.QDRANT_COLLECTION
        self.vector_size = vector_size
        self.url = url or settings.QDRANT_URL
        self.api_key = api_key or settings.QDRANT_API_KEY
        self.path = path or settings.QDRANT_PATH

        # Initialize Qdrant Client
        clean_url = self.url.strip() if self.url else ""
        if clean_url and clean_url.lower() not in ["none", "null", ""]:
            logger.info("connecting_to_remote_qdrant", url=clean_url)
            self.client = QdrantClient(url=clean_url, api_key=self.api_key)
        elif self.path:
            os.makedirs(self.path, exist_ok=True)
            logger.info("connecting_to_local_disk_qdrant", path=self.path)
            self.client = QdrantClient(path=self.path)
        else:
            logger.info("connecting_to_in_memory_qdrant")
            self.client = QdrantClient(location=":memory:")

        self._ensure_collection()

    def _ensure_collection(self) -> None:
        """Creates collection if it does not already exist."""
        try:
            collections = self.client.get_collections().collections
            exists = any(c.name == self.collection_name for c in collections)
            if not exists:
                logger.info("creating_qdrant_collection", name=self.collection_name, size=self.vector_size)
                self.client.create_collection(
                    collection_name=self.collection_name,
                    vectors_config=qmodels.VectorParams(
                        size=self.vector_size,
                        distance=qmodels.Distance.COSINE,
                    ),
                )
        except Exception as e:
            logger.warning("failed_to_ensure_collection", error=str(e))

    def upsert_chunks(self, chunks: List[DocumentChunk], vectors: List[List[float]]) -> None:
        """
        Upserts document chunks and their dense embeddings into Qdrant.
        """
        if not chunks or not vectors or len(chunks) != len(vectors):
            raise ValueError("Chunks and vectors must be non-empty and equal length.")

        points: List[qmodels.PointStruct] = []
        for chunk, vector in zip(chunks, vectors):
            point_id = str(uuid.uuid5(uuid.NAMESPACE_DNS, chunk.chunk_id))
            payload = {
                "chunk_id": chunk.chunk_id,
                "doc_id": chunk.doc_id,
                "doc_name": chunk.doc_name,
                "doc_type": chunk.doc_type.value,
                "text": chunk.text,
                "page_number": chunk.page_number,
                "section_title": chunk.section_title,
                "token_count": chunk.token_count,
                "metadata": chunk.metadata,
            }
            points.append(
                qmodels.PointStruct(
                    id=point_id,
                    vector=vector,
                    payload=payload,
                )
            )

        self.client.upsert(collection_name=self.collection_name, points=points)
        logger.info("upserted_points_to_qdrant", count=len(points))

    def search(
        self,
        query_vector: List[float],
        top_k: int = 5,
        filter_doc_ids: Optional[List[str]] = None,
    ) -> List[DocumentChunk]:
        """
        Executes cosine similarity search against dense embeddings in Qdrant.
        """
        query_filter = None
        if filter_doc_ids:
            query_filter = qmodels.Filter(
                must=[
                    qmodels.FieldCondition(
                        key="doc_id",
                        match=qmodels.MatchAny(any=filter_doc_ids),
                    )
                ]
            )

        hits = []
        if hasattr(self.client, "query_points"):
            response = self.client.query_points(
                collection_name=self.collection_name,
                query=query_vector,
                limit=top_k,
                query_filter=query_filter,
                with_payload=True,
            )
            hits = response.points
        elif hasattr(self.client, "search"):
            hits = self.client.search(
                collection_name=self.collection_name,
                query_vector=query_vector,
                limit=top_k,
                query_filter=query_filter,
                with_payload=True,
            )

        chunks: List[DocumentChunk] = []
        for hit in hits:
            p = hit.payload or {}
            chunk = DocumentChunk(
                chunk_id=p.get("chunk_id", str(hit.id)),
                doc_id=p.get("doc_id", ""),
                doc_name=p.get("doc_name", "Unknown"),
                doc_type=DocumentType(p.get("doc_type", "txt")),
                text=p.get("text", ""),
                page_number=p.get("page_number"),
                section_title=p.get("section_title"),
                token_count=p.get("token_count", 0),
                score=float(hit.score) if hit.score is not None else 0.0,
                metadata=p.get("metadata", {}),
            )
            chunks.append(chunk)

        return chunks

    def delete_by_doc_id(self, doc_id: str) -> None:
        """Deletes all chunks belonging to a document ID."""
        self.client.delete(
            collection_name=self.collection_name,
            points_selector=qmodels.FilterSelector(
                filter=qmodels.Filter(
                    must=[
                        qmodels.FieldCondition(
                            key="doc_id",
                            match=qmodels.MatchValue(value=doc_id),
                        )
                    ]
                )
            ),
        )
        logger.info("deleted_doc_from_qdrant", doc_id=doc_id)
