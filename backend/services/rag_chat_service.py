import asyncio
import json
import time
import uuid
from typing import Any, AsyncGenerator, Dict, List, Optional
from backend.agents.workflow import AgenticRAGWorkflow
from backend.rag.pipeline import RAGPipeline
from backend.schemas.chat import (
    AgentNodeName,
    AgentStep,
    ChatMessage,
    ChatRequest,
    ChatResponse,
    Citation,
)
from backend.utils.config import settings
from backend.utils.logger import get_logger

logger = get_logger(__name__)


class RAGChatService:
    """
    Dedicated service for RAG Knowledge Chat Mode.
    Executes dense + BM25 hybrid retrieval, reciprocal rank fusion,
    context validation, anti-hallucination verification, and inline citations.
    """

    def __init__(self, pipeline: Optional[RAGPipeline] = None):
        try:
            if pipeline is not None:
                self.pipeline = pipeline
            else:
                from backend.services.rag_service import rag_service
                self.pipeline = rag_service.pipeline

            self.workflow = AgenticRAGWorkflow(
                qdrant_store=self.pipeline.qdrant_store,
                bm25_index=self.pipeline.bm25_index,
                embedding_service=self.pipeline.embedding_service,
            )
            self._initialized = True
        except Exception as e:
            logger.error("failed_to_initialize_rag_pipeline", error=str(e))
            self._initialized = False

    async def chat(
        self,
        request: ChatRequest,
        is_hybrid_reasoning: bool = False,
        request_id: Optional[str] = None,
    ) -> ChatResponse:
        """
        Executes full agentic RAG workflow with citations and anti-hallucination checks.
        """
        start_time = time.perf_counter()
        req_id = request_id or f"req-{uuid.uuid4().hex[:8]}"

        if not self._initialized:
            step = AgentStep(
                node=AgentNodeName.CONTEXT_VALIDATOR,
                status="failed",
                summary="Knowledge vector store is initializing or offline",
                duration_ms=0.0,
            )
            return ChatResponse(
                answer="The knowledge base index is currently initializing or unavailable. Please upload documents in the Add Sources tab to begin.",
                citations=[],
                agent_steps=[step],
                is_grounded=False,
                retries_used=0,
                suggested_followups=[],
                latency_ms=0.0,
            )

        initial_state = {
            "query": request.query,
            "history": [{"role": m.role.value, "content": m.content} for m in request.history],
            "top_k": request.top_k or settings.DEFAULT_TOP_K or 5,
            "alpha": request.alpha if request.alpha is not None else settings.HYBRID_ALPHA,
            "filter_doc_ids": request.filter_doc_ids,
            "hybrid_reasoning": is_hybrid_reasoning,
            "request_id": req_id,
        }

        try:
            final_state = await self.workflow.ainvoke(initial_state)
            latency_ms = round((time.perf_counter() - start_time) * 1000, 2)

            followups = [
                "Can you provide more details from the relevant section?",
                "Which specific page or document was this cited from?",
                "How does this relate to other topics in the knowledge base?",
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
        except Exception as e:
            logger.error("rag_workflow_execution_failed", request_id=req_id, error=str(e))
            latency_ms = round((time.perf_counter() - start_time) * 1000, 2)
            step = AgentStep(
                node=AgentNodeName.ANSWER_GENERATOR,
                status="failed",
                summary=f"Retrieval error: {str(e)}",
                duration_ms=latency_ms,
            )
            return ChatResponse(
                answer=f"An error occurred while retrieving context from your documents: {str(e)}. Please check your uploaded sources.",
                citations=[],
                agent_steps=[step],
                is_grounded=False,
                retries_used=0,
                suggested_followups=[],
                latency_ms=latency_ms,
            )

    async def chat_stream(
        self,
        request: ChatRequest,
        is_hybrid_reasoning: bool = False,
        request_id: Optional[str] = None,
    ) -> AsyncGenerator[str, None]:
        """Streams RAG agent steps, citations, and answer chunks via SSE."""
        try:
            chat_resp = await self.chat(
                request,
                is_hybrid_reasoning=is_hybrid_reasoning,
                request_id=request_id,
            )

            # Stream node execution telemetry events
            for step in chat_resp.agent_steps:
                yield f"event: node_step\ndata: {step.model_dump_json()}\n\n"
                await asyncio.sleep(0.01)

            # Stream citations event
            citations_json = json.dumps([c.model_dump(mode="json") for c in chat_resp.citations])
            yield f"event: citations\ndata: {citations_json}\n\n"

            # Stream answer chunks
            answer_words = chat_resp.answer.split(" ")
            for i in range(0, len(answer_words), 3):
                chunk = " ".join(answer_words[i : i + 3]) + " "
                yield f"event: token\ndata: {json.dumps({'text': chunk})}\n\n"
                await asyncio.sleep(0.008)

            # Stream completion event
            yield f"event: done\ndata: {json.dumps({'latency_ms': chat_resp.latency_ms, 'retries': chat_resp.retries_used})}\n\n"

        except Exception as e:
            logger.error("rag_chat_stream_failed", request_id=request_id, error=str(e))
            yield f"event: error\ndata: {json.dumps({'error': str(e)})}\n\n"


rag_chat_service = RAGChatService()
