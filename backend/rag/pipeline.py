import json
import os
import sqlite3
import uuid
from datetime import datetime
from typing import Dict, List, Optional, Tuple
from backend.embeddings.gemini import GeminiEmbeddingService
from backend.ingestion.chunker import TextChunker
from backend.ingestion.loaders import DocumentLoaders
from backend.retrieval.bm25 import BM25Index
from backend.schemas.documents import Document, DocumentChunk, DocumentStatus, DocumentType
from backend.utils.config import settings
from backend.utils.logger import get_logger
from backend.vectorstore.qdrant import QdrantStore

logger = get_logger(__name__)


class RAGPipeline:
    """
    Central RAG engine coordinating document ingestion, chunking,
    dense vector embedding generation, Qdrant indexing, and BM25 sparse indexing.
    Provides full SQLite persistence for documents, chunks, and metadata across restarts.
    """

    def __init__(
        self,
        qdrant_store: Optional[QdrantStore] = None,
        bm25_index: Optional[BM25Index] = None,
        embedding_service: Optional[GeminiEmbeddingService] = None,
        db_path: Optional[str] = None,
    ):
        self.db_path = db_path or settings.SQLITE_DB_PATH
        self.embedding_service = embedding_service or GeminiEmbeddingService()
        self.qdrant_store = qdrant_store or QdrantStore()
        self.bm25_index = bm25_index or BM25Index()
        self.loaders = DocumentLoaders(
            chunk_size=settings.DEFAULT_CHUNK_SIZE,
            chunk_overlap=settings.DEFAULT_CHUNK_OVERLAP,
        )
        self.documents: Dict[str, Document] = {}
        self.chunks_by_doc: Dict[str, List[DocumentChunk]] = {}

        # 1. Initialize SQLite schema for documents and chunks
        self._init_sqlite()

        # 2. Restore existing documents & chunks or seed default knowledge
        self._restore_or_seed_knowledge()

    def _get_connection(self) -> sqlite3.Connection:
        db_dir = os.path.dirname(os.path.abspath(self.db_path))
        if db_dir:
            os.makedirs(db_dir, exist_ok=True)
        conn = sqlite3.connect(self.db_path, check_same_thread=False)
        conn.row_factory = sqlite3.Row
        conn.execute("PRAGMA foreign_keys = ON;")
        return conn

    def _init_sqlite(self) -> None:
        """Initializes SQLite schema for document metadata and extracted chunks."""
        try:
            with self._get_connection() as conn:
                conn.execute(
                    """
                    CREATE TABLE IF NOT EXISTS documents (
                        id TEXT PRIMARY KEY,
                        name TEXT NOT NULL,
                        type TEXT NOT NULL,
                        status TEXT NOT NULL,
                        size_bytes INTEGER NOT NULL,
                        chunk_count INTEGER NOT NULL,
                        source_url TEXT,
                        error_message TEXT,
                        metadata_json TEXT,
                        created_at TEXT NOT NULL,
                        updated_at TEXT NOT NULL
                    );
                    """
                )
                conn.execute(
                    """
                    CREATE TABLE IF NOT EXISTS document_chunks (
                        chunk_id TEXT PRIMARY KEY,
                        doc_id TEXT NOT NULL,
                        doc_name TEXT NOT NULL,
                        doc_type TEXT NOT NULL,
                        chunk_index INTEGER NOT NULL,
                        text TEXT NOT NULL,
                        page_number INTEGER,
                        section_title TEXT,
                        token_count INTEGER,
                        metadata_json TEXT,
                        created_at TEXT NOT NULL,
                        FOREIGN KEY (doc_id) REFERENCES documents(id) ON DELETE CASCADE
                    );
                    """
                )
                conn.execute(
                    """
                    CREATE INDEX IF NOT EXISTS idx_chunks_doc_id ON document_chunks(doc_id);
                    """
                )
                conn.commit()
            logger.info("rag_pipeline_sqlite_initialized", db_path=self.db_path)
        except Exception as e:
            logger.error("failed_to_init_rag_pipeline_sqlite", error=str(e))

    def _restore_or_seed_knowledge(self) -> None:
        """
        Restores documents, chunks, and BM25 index from persistent SQLite storage.
        If database has no documents, seeds initial documentation.
        """
        try:
            with self._get_connection() as conn:
                doc_rows = conn.execute("SELECT * FROM documents ORDER BY created_at ASC").fetchall()
                chunk_rows = conn.execute("SELECT * FROM document_chunks ORDER BY doc_id, chunk_index ASC").fetchall()

            if doc_rows:
                all_restored_chunks: List[DocumentChunk] = []

                # Restore documents
                for r in doc_rows:
                    meta = json.loads(r["metadata_json"]) if r["metadata_json"] else {}
                    doc = Document(
                        id=r["id"],
                        name=r["name"],
                        type=DocumentType(r["type"]),
                        status=DocumentStatus(r["status"]),
                        size_bytes=r["size_bytes"],
                        chunk_count=r["chunk_count"],
                        source_url=r["source_url"],
                        error_message=r["error_message"],
                        metadata=meta,
                        created_at=r["created_at"],
                        updated_at=r["updated_at"],
                    )
                    self.documents[doc.id] = doc
                    self.chunks_by_doc[doc.id] = []

                # Restore chunks
                for cr in chunk_rows:
                    meta = json.loads(cr["metadata_json"]) if cr["metadata_json"] else {}
                    chunk = DocumentChunk(
                        chunk_id=cr["chunk_id"],
                        doc_id=cr["doc_id"],
                        doc_name=cr["doc_name"],
                        doc_type=DocumentType(cr["doc_type"]),
                        text=cr["text"],
                        page_number=cr["page_number"],
                        section_title=cr["section_title"],
                        token_count=cr["token_count"] or 0,
                        metadata=meta,
                    )
                    self.chunks_by_doc[chunk.doc_id].append(chunk)
                    all_restored_chunks.append(chunk)

                # Rebuild BM25 indexes from persisted chunks
                if all_restored_chunks:
                    self.bm25_index.index_chunks(all_restored_chunks)

                logger.info(
                    "restored_knowledge_from_sqlite",
                    document_count=len(self.documents),
                    chunk_count=len(all_restored_chunks),
                )
                return

        except Exception as e:
            logger.error("error_restoring_knowledge_from_sqlite", error=str(e))

        # Seed initial knowledge if empty
        self._seed_default_knowledge()

    def _seed_default_knowledge(self) -> None:
        """Pre-seeds foundational documentation on Agentic RAG and persists to SQLite."""
        seed_doc_id = "doc-synthetix-core-arch"
        if seed_doc_id in self.documents:
            return

        seed_content = (
            "# AskDoc AI Intelligence — Agentic RAG Architecture Manual\n\n"
            "## 1. System Overview\n"
            "AskDoc is an enterprise-grade Autonomous Agentic Retrieval-Augmented Generation platform. "
            "It integrates hybrid dense vector embeddings (Google Gemini embedding models) and sparse lexical inverted indices (BM25Okapi) "
            "with a deterministic LangGraph cyclic workflow and strict anti-hallucination verification.\n\n"
            "## 2. Hybrid Retrieval with Reciprocal Rank Fusion (RRF)\n"
            "Traditional RAG pipelines rely strictly on semantic embeddings, which often struggle with exact keyword queries such as model numbers, "
            "IDs, and code symbols. AskDoc solves this with Reciprocal Rank Fusion (RRF). Given a ranked list of dense results R_dense and "
            "sparse results R_sparse, the RRF score is computed as RRF(d) = sum(1 / (k + rank(d))) where k=60. An alpha balancing factor "
            "(default 0.5) allows tuning between dense semantic capture and sparse lexical precision.\n\n"
            "## 3. LangGraph Cyclic Self-Correction and Retry Loops\n"
            "The query workflow operates through dedicated nodes: Query Analyzer, Query Rewriter, Retriever, Hybrid Search, "
            "Reranker, Context Validator, Answer Generator, and Answer Verifier. "
            "The Context Validator checks if the retrieved chunks meet the minimum similarity threshold. If context is deemed "
            "insufficient and retry_count < 2, the workflow branches back to Query Rewriter to expand terms and broaden retrieval scope.\n\n"
            "## 4. Anti-Hallucination and Verification\n"
            "If retries are exhausted without finding relevant knowledge, the Answer Generator refuses to speculate and transparently "
            "notifies the user. The Answer Verifier inspects every claim and tags citations with document names, page numbers, and relevance scores."
        )

        now = datetime.utcnow().isoformat()
        doc = Document(
            id=seed_doc_id,
            name="AskDoc_Architecture_Manual.md",
            type=DocumentType.MARKDOWN,
            status=DocumentStatus.INDEXED,
            size_bytes=len(seed_content.encode("utf-8")),
            chunk_count=0,
            metadata={"is_system_doc": True, "category": "Architecture"},
            created_at=now,
            updated_at=now,
        )
        self.documents[seed_doc_id] = doc

        chunks = self.loaders.load_text(
            text_content=seed_content,
            filename=doc.name,
            doc_id=seed_doc_id,
            doc_type=DocumentType.MARKDOWN,
        )
        doc.chunk_count = len(chunks)
        self.chunks_by_doc[seed_doc_id] = chunks
        self.bm25_index.index_chunks(chunks)

        # Persist seed document and chunks to SQLite
        self._persist_doc_and_chunks(doc, chunks)

    def _persist_doc_and_chunks(self, doc: Document, chunks: List[DocumentChunk]) -> None:
        """Persists document metadata and chunks into SQLite database."""
        try:
            with self._get_connection() as conn:
                conn.execute(
                    """
                    INSERT OR REPLACE INTO documents 
                    (id, name, type, status, size_bytes, chunk_count, source_url, error_message, metadata_json, created_at, updated_at)
                    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                    """,
                    (
                        doc.id,
                        doc.name,
                        doc.type.value,
                        doc.status.value,
                        doc.size_bytes,
                        doc.chunk_count,
                        doc.source_url,
                        doc.error_message,
                        json.dumps(doc.metadata or {}),
                        doc.created_at.isoformat() if hasattr(doc.created_at, "isoformat") else str(doc.created_at),
                        doc.updated_at.isoformat() if hasattr(doc.updated_at, "isoformat") else (str(doc.updated_at) if doc.updated_at else datetime.utcnow().isoformat()),
                    ),
                )

                chunk_records = [
                    (
                        c.chunk_id,
                        c.doc_id,
                        c.doc_name,
                        c.doc_type.value,
                        idx,
                        c.text,
                        c.page_number,
                        c.section_title,
                        c.token_count,
                        json.dumps(c.metadata or {}),
                        datetime.utcnow().isoformat(),
                    )
                    for idx, c in enumerate(chunks)
                ]

                conn.executemany(
                    """
                    INSERT OR REPLACE INTO document_chunks
                    (chunk_id, doc_id, doc_name, doc_type, chunk_index, text, page_number, section_title, token_count, metadata_json, created_at)
                    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                    """,
                    chunk_records,
                )
                conn.commit()
            logger.info("persisted_document_to_sqlite", doc_id=doc.id, chunks=len(chunks))
        except Exception as e:
            logger.error("failed_to_persist_document_to_sqlite", doc_id=doc.id, error=str(e))

    async def ingest_document(
        self,
        name: str,
        doc_type: DocumentType,
        content_bytes: Optional[bytes] = None,
        text_content: Optional[str] = None,
        source_url: Optional[str] = None,
    ) -> Document:
        """
        Parses, chunks, embeds, and indexes a new document into both Qdrant and BM25,
        and saves it to SQLite persistent storage.
        """
        # Check duplicate or overwrite failed doc
        for existing in list(self.documents.values()):
            if existing.name == name and existing.type == doc_type:
                if existing.status == DocumentStatus.INDEXED and existing.chunk_count > 0:
                    logger.info("document_already_exists_and_indexed", name=name, doc_id=existing.id)
                    return existing
                else:
                    logger.info("removing_failed_or_empty_document_for_reingestion", name=name, doc_id=existing.id)
                    self.delete_document(existing.id)
                    break

        now = datetime.utcnow().isoformat()
        doc_id = f"doc-{uuid.uuid4().hex[:12]}"
        doc = Document(
            id=doc_id,
            name=name,
            type=doc_type,
            status=DocumentStatus.PROCESSING,
            size_bytes=len(content_bytes) if content_bytes else (len(text_content.encode("utf-8")) if text_content else 0),
            source_url=source_url,
            created_at=now,
            updated_at=now,
        )
        self.documents[doc_id] = doc

        try:
            # 1. Extraction & Chunking
            chunks: List[DocumentChunk] = []
            if doc_type == DocumentType.PDF and content_bytes:
                chunks = self.loaders.load_pdf(content_bytes, name, doc_id)
            elif doc_type == DocumentType.DOCX and content_bytes:
                chunks = self.loaders.load_docx(content_bytes, name, doc_id)
            elif (doc_type in [DocumentType.TXT, DocumentType.MARKDOWN, DocumentType.CODE]) and (text_content or content_bytes):
                raw_text = text_content if text_content else content_bytes.decode("utf-8", errors="ignore")
                chunks = self.loaders.load_text(raw_text, name, doc_id, doc_type)
            elif doc_type == DocumentType.WEBSITE and source_url:
                chunks, meta = await self.loaders.load_website(source_url, doc_id, name)
                doc.metadata.update(meta)
            elif doc_type == DocumentType.GITHUB and source_url:
                chunks, meta = await self.loaders.load_github_repository(source_url, doc_id)
                doc.metadata.update(meta)
            else:
                raise ValueError(f"Unsupported document configuration for {name}")

            if not chunks:
                doc.status = DocumentStatus.FAILED
                doc.error_message = "No text could be extracted or chunked from document."
                self._persist_doc_and_chunks(doc, [])
                raise ValueError(doc.error_message)

            # 2. Embedding Generation (Real Gemini Embeddings - no mock fallback)
            texts = [c.text for c in chunks]
            vectors = await self.embedding_service.get_embeddings(texts)

            # 3. Dense Indexing (Qdrant)
            self.qdrant_store.upsert_chunks(chunks, vectors)

            # 4. Sparse Indexing (BM25)
            self.bm25_index.index_chunks(chunks)

            # 5. Update State
            doc.chunk_count = len(chunks)
            doc.status = DocumentStatus.INDEXED
            doc.updated_at = datetime.utcnow().isoformat()
            self.chunks_by_doc[doc_id] = chunks

            # 6. Persist to SQLite
            self._persist_doc_and_chunks(doc, chunks)

            logger.info("document_ingested_successfully", doc_id=doc_id, name=name, chunks=len(chunks))
            return doc

        except Exception as e:
            logger.error("ingestion_failed", doc_id=doc_id, error=str(e))
            doc.status = DocumentStatus.FAILED
            doc.error_message = str(e)
            doc.updated_at = datetime.utcnow().isoformat()
            self._persist_doc_and_chunks(doc, [])
            raise RuntimeError(f"Failed to process and index document '{name}': {e}") from e

    def delete_document(self, doc_id: str) -> bool:
        """Deletes a document from SQLite database, Qdrant vector store, and BM25 index."""
        if doc_id not in self.documents:
            return False

        # 1. Remove from Qdrant
        try:
            self.qdrant_store.delete_by_doc_id(doc_id)
        except Exception as e:
            logger.warning("qdrant_delete_failed", error=str(e))

        # 2. Remove from BM25
        self.bm25_index.remove_by_doc_id(doc_id)

        # 3. Remove from SQLite
        try:
            with self._get_connection() as conn:
                conn.execute("DELETE FROM document_chunks WHERE doc_id = ?", (doc_id,))
                conn.execute("DELETE FROM documents WHERE id = ?", (doc_id,))
                conn.commit()
            logger.info("deleted_doc_from_sqlite", doc_id=doc_id)
        except Exception as e:
            logger.error("failed_to_delete_doc_from_sqlite", doc_id=doc_id, error=str(e))

        # 4. Remove in-memory references
        self.chunks_by_doc.pop(doc_id, None)
        self.documents.pop(doc_id, None)
        logger.info("document_deleted", doc_id=doc_id)
        return True

    def get_document(self, doc_id: str) -> Optional[Document]:
        return self.documents.get(doc_id)

    def list_documents(self) -> List[Document]:
        return list(self.documents.values())

    def get_chunks(self, doc_id: str) -> List[DocumentChunk]:
        return self.chunks_by_doc.get(doc_id, [])
