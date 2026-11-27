import time
import uuid
from typing import List, Optional
from fastapi import APIRouter, HTTPException
from fastapi.responses import StreamingResponse
from backend.schemas.chat import (
    ChatMode,
    ChatRequest,
    ChatResponse,
    ConversationDetail,
    ConversationSummary,
    CreateConversationRequest,
    RenameConversationRequest,
)
from backend.services.chat_manager import chat_manager
from backend.services.conversation_memory import conversation_memory
from backend.utils.logger import get_logger

logger = get_logger(__name__)
router = APIRouter(prefix="/api", tags=["chat", "conversations"])


@router.post("/chat", response_model=ChatResponse)
async def chat(request: ChatRequest):
    """
    Unified chat endpoint supporting:
    - Mode 1: General AI Chat (daily conversation, coding, math, study, writing)
    - Mode 2: RAG Knowledge Chat (grounded in uploaded documents with citations)
    - Mode 3: Auto Mode (intelligent query router)
    """
    if not request.query.strip():
        raise HTTPException(status_code=400, detail="Query cannot be empty.")

    request_id = f"req-{uuid.uuid4().hex[:8]}"
    start_time = time.perf_counter()
    logger.info(
        "chat_request_received",
        request_id=request_id,
        query=request.query,
        mode=request.mode.value,
        filter_doc_ids=request.filter_doc_ids,
    )
    try:
        response = await chat_manager.chat(request, request_id=request_id)
        duration_ms = round((time.perf_counter() - start_time) * 1000, 2)
        logger.info(
            "response_sent",
            request_id=request_id,
            duration_ms=duration_ms,
            citations_count=len(response.citations),
            answer_length=len(response.answer),
        )
        return response
    except Exception as e:
        duration_ms = round((time.perf_counter() - start_time) * 1000, 2)
        logger.error("chat_request_failed", request_id=request_id, error=str(e), duration_ms=duration_ms)
        raise HTTPException(status_code=500, detail=str(e))


@router.post("/chat/stream")
async def chat_stream(request: ChatRequest):
    """
    Server-Sent Events (SSE) streaming endpoint supporting all 3 modes:
    Streams mode resolution, agent node steps, citation references,
    and real-time answer token chunks.
    """
    if not request.query.strip():
        raise HTTPException(status_code=400, detail="Query cannot be empty.")

    request_id = f"req-{uuid.uuid4().hex[:8]}"
    logger.info(
        "chat_request_received",
        request_id=request_id,
        query=request.query,
        mode=request.mode.value,
        is_stream=True,
        filter_doc_ids=request.filter_doc_ids,
    )
    generator = chat_manager.chat_stream(request, request_id=request_id)
    return StreamingResponse(
        generator,
        media_type="text/event-stream",
        headers={
            "Cache-Control": "no-cache",
            "Connection": "keep-alive",
            "X-Accel-Buffering": "no",
        },
    )


# -------------------------------------------------------------
# Conversation Session Management Endpoints (SQLite Persistent)
# -------------------------------------------------------------


@router.get("/conversations", response_model=List[ConversationSummary])
async def list_conversations():
    """Lists all stored conversation sessions ordered by most recently updated."""
    return conversation_memory.list_conversations()


@router.post("/conversations", response_model=ConversationSummary)
async def create_conversation(req: CreateConversationRequest):
    """Creates a new conversation session."""
    return conversation_memory.create_conversation(title=req.title or "New Chat", mode=req.mode.value)


@router.get("/conversations/{conv_id}", response_model=ConversationDetail)
async def get_conversation(conv_id: str):
    """Gets details and message history of a specific conversation session."""
    conv = conversation_memory.get_conversation(conv_id)
    if not conv:
        raise HTTPException(status_code=404, detail="Conversation not found.")
    return conv


@router.patch("/conversations/{conv_id}", response_model=dict)
async def rename_conversation(conv_id: str, req: RenameConversationRequest):
    """Renames an existing conversation session."""
    success = conversation_memory.rename_conversation(conv_id, req.title)
    if not success:
        raise HTTPException(status_code=404, detail="Conversation not found.")
    return {"status": "success", "id": conv_id, "title": req.title}


@router.delete("/conversations/{conv_id}", response_model=dict)
async def delete_conversation(conv_id: str):
    """Deletes an entire conversation session and all its stored messages."""
    success = conversation_memory.delete_conversation(conv_id)
    if not success:
        raise HTTPException(status_code=404, detail="Conversation not found.")
    return {"status": "deleted", "id": conv_id}


@router.delete("/conversations/{conv_id}/messages", response_model=dict)
async def clear_conversation_messages(conv_id: str):
    """Clears all messages within a conversation while keeping the session."""
    conversation_memory.clear_messages(conv_id)
    return {"status": "cleared", "id": conv_id}
