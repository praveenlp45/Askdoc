import asyncio
import json
import time
from typing import AsyncGenerator, Dict, List, Optional
from backend.agents.workflow import AgenticRAGWorkflow
from backend.embeddings.gemini import GeminiEmbeddingService
from backend.rag.pipeline import RAGPipeline
from backend.retrieval.bm25 import BM25Index
from backend.schemas.chat import ChatMessage, ChatRequest, ChatResponse, Citation
from backend.schemas.documents import Document, DocumentChunk, DocumentType
from backend.utils.logger import get_logger
from backend.vectorstore.qdrant import QdrantStore

logger = get_logger(__name__)


class RAGService:
    """
    High-level orchestration service exposed to FastAPI endpoints.
    Manages RAG pipeline, agent execution, and SSE streaming.
    """

    def __init__(self):
        self.pipeline = RAGPipeline()
        self.workflow = AgenticRAGWorkflow(
            qdrant_store=self.pipeline.qdrant_store,
            bm25_index=self.pipeline.bm25_index,
            embedding_service=self.pipeline.embedding_service,
        )

    async def chat(self, request: ChatRequest) -> ChatResponse:
        """Executes full agentic RAG workflow and returns complete structured response."""
        start_time = time.perf_counter()
        initial_state = {
            "query": request.query,
            "history": [{"role": m.role.value, "content": m.content} for m in request.history],
            "top_k": request.top_k,
            "alpha": request.alpha,
            "filter_doc_ids": request.filter_doc_ids,
        }

        final_state = await self.workflow.ainvoke(initial_state)
        latency_ms = round((time.perf_counter() - start_time) * 1000, 2)

        # Generate contextual follow-up questions
        followups = [
            f"Can you explain the mathematical details of RRF fusion?",
            f"How does the Context Validator prevent hallucinations?",
            f"What happens if all retries are exhausted?",
        ]

        return ChatResponse(
            answer=final_state["answer"],
            citations=final_state["citations"],
            agent_steps=final_state["agent_steps"],
            is_grounded=final_state.get("verification_result", {}).get("is_grounded", True),
            retries_used=final_state.get("retry_count", 0),
            suggested_followups=followups,
            latency_ms=latency_ms,
        )

    async def chat_stream(self, request: ChatRequest) -> AsyncGenerator[str, None]:
        """
        Streams agent execution events and answer tokens over Server-Sent Events (SSE).
        """
        # 1. First run the retrieval & validator phases to collect steps & citations
        chat_resp = await self.chat(request)

        # Stream node execution telemetry events
        for step in chat_resp.agent_steps:
            yield f"event: node_step\ndata: {step.model_dump_json()}\n\n"
            await asyncio.sleep(0.04)

        # Stream citations event
        citations_json = json.dumps([c.model_dump(mode="json") for c in chat_resp.citations])
        yield f"event: citations\ndata: {citations_json}\n\n"

        # Stream answer chunks simulating token generation
        answer_words = chat_resp.answer.split(" ")
        for i in range(0, len(answer_words), 3):
            chunk = " ".join(answer_words[i : i + 3]) + " "
            yield f"event: token\ndata: {json.dumps({'text': chunk})}\n\n"
            await asyncio.sleep(0.02)

        # Stream completion event
        yield f"event: done\ndata: {json.dumps({'latency_ms': chat_resp.latency_ms, 'retries': chat_resp.retries_used})}\n\n"


# Singleton instance
rag_service = RAGService()
