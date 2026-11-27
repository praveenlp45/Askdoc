import pytest
from backend.retrieval.bm25 import BM25Index
from backend.retrieval.hybrid import HybridRetriever
from backend.retrieval.reranker import Reranker
from backend.schemas.documents import DocumentChunk, DocumentType


def test_bm25_index_and_search():
    index = BM25Index()
    chunks = [
        DocumentChunk(
            chunk_id="c1",
            doc_id="d1",
            doc_name="doc1.txt",
            doc_type=DocumentType.TXT,
            text="Quantum computing enables exponential speedup for factorization algorithms.",
        ),
        DocumentChunk(
            chunk_id="c2",
            doc_id="d2",
            doc_name="doc2.txt",
            doc_type=DocumentType.TXT,
            text="Photosynthesis is the process by which green plants transform sunlight into glucose.",
        ),
    ]
    index.index_chunks(chunks)

    results = index.search("quantum factorization", top_k=2)
    assert len(results) > 0
    assert results[0].chunk_id == "c1"
    assert results[0].score is not None
    assert results[0].score > 0.0


def test_hybrid_rrf_fusion():
    retriever = HybridRetriever(rrf_k=60)
    c1 = DocumentChunk(chunk_id="c1", doc_id="d1", doc_name="A", doc_type=DocumentType.TXT, text="Alpha")
    c2 = DocumentChunk(chunk_id="c2", doc_id="d2", doc_name="B", doc_type=DocumentType.TXT, text="Beta")
    c3 = DocumentChunk(chunk_id="c3", doc_id="d3", doc_name="C", doc_type=DocumentType.TXT, text="Gamma")

    dense_results = [c1, c2]
    sparse_results = [c2, c3]

    fused = retriever.fuse(dense_results, sparse_results, alpha=0.5, top_k=3)
    assert len(fused) == 3
    # c2 appeared in both rankings, should rank higher
    assert fused[0].chunk_id == "c2"


def test_reranker():
    reranker = Reranker()
    c1 = DocumentChunk(
        chunk_id="c1", doc_id="d1", doc_name="A", doc_type=DocumentType.TXT,
        text="A general discussion of AI systems and databases."
    )
    c2 = DocumentChunk(
        chunk_id="c2", doc_id="d2", doc_name="B", doc_type=DocumentType.TXT,
        text="LangGraph cyclic state graph execution with self-correcting retrieval."
    )
    reranked = reranker.rerank("LangGraph cyclic retrieval", [c1, c2])
    assert len(reranked) == 2
    assert reranked[0].chunk_id == "c2"
