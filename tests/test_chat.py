import pytest
from backend.agents.workflow import AgenticRAGWorkflow
from backend.embeddings.gemini import GeminiEmbeddingService
from backend.retrieval.bm25 import BM25Index
from backend.schemas.documents import DocumentChunk, DocumentType
from backend.vectorstore.qdrant import QdrantStore


@pytest.mark.asyncio
async def test_agent_graph_execution():
    qdrant = QdrantStore(path=None)  # in-memory
    bm25 = BM25Index()
    embedding = GeminiEmbeddingService()

    # Pre-populate sample chunk
    chunk = DocumentChunk(
        chunk_id="test-chunk-1",
        doc_id="test-doc-1",
        doc_name="Manual.md",
        doc_type=DocumentType.MARKDOWN,
        text="LangGraph enables multi-node cyclic graph workflows with conditional retries.",
    )
    bm25.index_chunks([chunk])

    workflow = AgenticRAGWorkflow(
        qdrant_store=qdrant,
        bm25_index=bm25,
        embedding_service=embedding,
    )

    initial_state = {
        "query": "How does LangGraph enable cyclic workflows?",
        "history": [],
        "top_k": 3,
        "alpha": 0.5,
    }

    result = await workflow.ainvoke(initial_state)

    assert "answer" in result
    assert len(result["answer"]) > 0
    assert len(result["agent_steps"]) >= 6
    # Verify node execution sequence
    node_names = [s.node.value for s in result["agent_steps"]]
    assert "query_analyzer" in node_names
    assert "query_rewriter" in node_names
    assert "retriever" in node_names
    assert "hybrid_search" in node_names
    assert "reranker" in node_names
    assert "context_validator" in node_names
    assert "answer_generator" in node_names
    assert "answer_verifier" in node_names
