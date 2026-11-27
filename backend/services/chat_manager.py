import asyncio
import json
import time
import uuid
from typing import AsyncGenerator, Dict, List, Optional
from backend.schemas.chat import (
    ChatMessage,
    ChatMode,
    ChatRequest,
    ChatResponse,
    MessageRole,
)
from backend.services.conversation_memory import conversation_memory
from backend.services.general_chat_service import general_chat_service
from backend.services.query_router import query_router
from backend.services.rag_chat_service import rag_chat_service
from backend.utils.logger import get_logger

logger = get_logger(__name__)


class ChatManager:
    """
    Unified Chat Orchestrator for Dual-Mode AI Assistant.
    Routes requests according to mode (General, RAG, Auto).
    Coordinates conversation memory persistence, streaming, and error isolation.
    """

    def __init__(self):
        self.router = query_router
        self.general_service = general_chat_service
        self.rag_service = rag_chat_service
        self.memory = conversation_memory

    def _get_document_titles(self) -> List[str]:
        """Gets titles of currently indexed documents for intelligent routing."""
        try:
            if hasattr(self.rag_service, "pipeline") and self.rag_service.pipeline:
                return [d.name for d in self.rag_service.pipeline.list_documents()]
        except Exception:
            pass
        return []

    async def chat(self, request: ChatRequest, request_id: Optional[str] = None) -> ChatResponse:
        """
        Executes unified chat request according to mode and persists conversation history.
        """
        req_id = request_id or f"req-{uuid.uuid4().hex[:8]}"
        conv_id = request.conversation_id or f"conv-{uuid.uuid4().hex[:12]}"

        # Retrieve prior conversation history if not supplied in request
        history = request.history
        if not history and conv_id:
            db_messages = self.memory.get_messages(conv_id, limit=12)
            history = [
                ChatMessage(
                    role=MessageRole(m["role"]),
                    content=m["content"],
                    timestamp=m.get("timestamp"),
                )
                for m in db_messages
            ]

        doc_titles = self._get_document_titles()
        has_documents = len(doc_titles) > 0

        # Determine execution mode
        resolved_mode = request.mode
        if request.mode == ChatMode.AUTO:
            resolved_mode = self.router.route(
                request.query,
                has_documents=has_documents,
                document_titles=doc_titles,
            )

        logger.info(
            "executing_chat",
            request_id=req_id,
            requested_mode=request.mode.value,
            resolved_mode=resolved_mode.value,
            conv_id=conv_id,
            has_documents=has_documents,
        )

        # Execute appropriate service
        if resolved_mode == ChatMode.GENERAL:
            response = await self.general_service.chat(
                query=request.query,
                history=history,
            )
        elif resolved_mode == ChatMode.HYBRID:
            response = await self.rag_service.chat(
                request=request,
                is_hybrid_reasoning=True,
                request_id=req_id,
            )
        else:  # RAG
            response = await self.rag_service.chat(
                request=request,
                is_hybrid_reasoning=False,
                request_id=req_id,
            )

        response.conversation_id = conv_id
        response.resolved_mode = resolved_mode

        # Persist messages to SQLite memory
        try:
            self.memory.add_message(
                conv_id=conv_id,
                role="user",
                content=request.query,
                mode=request.mode.value,
            )
            self.memory.add_message(
                conv_id=conv_id,
                role="assistant",
                content=response.answer,
                mode=resolved_mode.value,
                citations=[c.model_dump(mode="json") for c in response.citations],
                agent_steps=[s.model_dump(mode="json") for s in response.agent_steps],
            )
        except Exception as e:
            logger.warning("failed_to_persist_chat_memory", error=str(e))

        return response

    async def chat_stream(self, request: ChatRequest, request_id: Optional[str] = None) -> AsyncGenerator[str, None]:
        """
        Streams events and answer tokens over Server-Sent Events (SSE).
        """
        req_id = request_id or f"req-{uuid.uuid4().hex[:8]}"
        conv_id = request.conversation_id or f"conv-{uuid.uuid4().hex[:12]}"
        doc_titles = self._get_document_titles()
        has_documents = len(doc_titles) > 0

        resolved_mode = request.mode
        if request.mode == ChatMode.AUTO:
            resolved_mode = self.router.route(
                request.query,
                has_documents=has_documents,
                document_titles=doc_titles,
            )

        # First event: inform client of resolved mode, conversation_id, and request_id
        yield f"event: mode\ndata: {json.dumps({'mode': resolved_mode.value, 'conversation_id': conv_id, 'request_id': req_id})}\n\n"

        if resolved_mode == ChatMode.GENERAL:
            generator = self.general_service.chat_stream(
                query=request.query,
                history=request.history,
            )
        elif resolved_mode == ChatMode.HYBRID:
            generator = self.rag_service.chat_stream(
                request=request,
                is_hybrid_reasoning=True,
                request_id=req_id,
            )
        else:
            generator = self.rag_service.chat_stream(
                request=request,
                is_hybrid_reasoning=False,
                request_id=req_id,
            )

        accumulated_answer = ""
        accumulated_citations = []
        accumulated_steps = []

        async for chunk in generator:
            if "event: token" in chunk:
                # Extract text chunk
                try:
                    data_str = chunk.split("data: ")[1].split("\n\n")[0]
                    data_obj = json.loads(data_str)
                    accumulated_answer += data_obj.get("text", "")
                except Exception:
                    pass
            elif "event: citations" in chunk:
                try:
                    data_str = chunk.split("data: ")[1].split("\n\n")[0]
                    accumulated_citations = json.loads(data_str)
                except Exception:
                    pass
            elif "event: node_step" in chunk:
                try:
                    data_str = chunk.split("data: ")[1].split("\n\n")[0]
                    accumulated_steps.append(json.loads(data_str))
                except Exception:
                    pass

            yield chunk

        # Persist completed conversation turns to SQLite
        try:
            self.memory.add_message(
                conv_id=conv_id,
                role="user",
                content=request.query,
                mode=request.mode.value,
            )
            self.memory.add_message(
                conv_id=conv_id,
                role="assistant",
                content=accumulated_answer,
                mode=resolved_mode.value,
                citations=accumulated_citations,
                agent_steps=accumulated_steps,
            )
        except Exception as e:
            logger.warning("failed_to_persist_stream_chat_memory", error=str(e))


chat_manager = ChatManager()
