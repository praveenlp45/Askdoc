from datetime import datetime
from enum import Enum
from typing import Any, Dict, List, Optional
from pydantic import BaseModel, Field
from backend.schemas.documents import DocumentType


class MessageRole(str, Enum):
    USER = "user"
    ASSISTANT = "assistant"
    SYSTEM = "system"


class ChatMode(str, Enum):
    GENERAL = "general"
    RAG = "rag"
    AUTO = "auto"
    HYBRID = "hybrid"


class AgentNodeName(str, Enum):
    QUERY_ANALYZER = "query_analyzer"
    QUERY_REWRITER = "query_rewriter"
    RETRIEVER = "retriever"
    HYBRID_SEARCH = "hybrid_search"
    RERANKER = "reranker"
    CONTEXT_VALIDATOR = "context_validator"
    ANSWER_GENERATOR = "answer_generator"
    ANSWER_VERIFIER = "answer_verifier"


class AgentStep(BaseModel):
    node: AgentNodeName
    status: str = "completed"  # started, completed, retrying, skipped, failed
    summary: str
    duration_ms: float = 0.0
    details: Dict[str, Any] = Field(default_factory=dict)
    timestamp: datetime = Field(default_factory=datetime.utcnow)


class Citation(BaseModel):
    chunk_id: str
    doc_id: str
    doc_name: str
    doc_type: DocumentType
    page_number: Optional[int] = None
    section_title: Optional[str] = None
    text_snippet: str
    relevance_score: float
    metadata: Dict[str, Any] = Field(default_factory=dict)


class ChatMessage(BaseModel):
    id: Optional[str] = None
    role: MessageRole
    content: str
    mode: Optional[ChatMode] = None
    timestamp: datetime = Field(default_factory=datetime.utcnow)
    citations: List[Citation] = Field(default_factory=list)
    agent_steps: List[AgentStep] = Field(default_factory=list)


class ChatRequest(BaseModel):
    query: str
    conversation_id: Optional[str] = None
    mode: ChatMode = ChatMode.AUTO
    history: List[ChatMessage] = Field(default_factory=list)
    top_k: Optional[int] = None
    alpha: Optional[float] = None
    filter_doc_ids: Optional[List[str]] = None
    stream: bool = False


class ChatResponse(BaseModel):
    answer: str
    conversation_id: Optional[str] = None
    resolved_mode: ChatMode = ChatMode.GENERAL
    citations: List[Citation] = Field(default_factory=list)
    agent_steps: List[AgentStep] = Field(default_factory=list)
    is_grounded: bool = True
    retries_used: int = 0
    suggested_followups: List[str] = Field(default_factory=list)
    latency_ms: float = 0.0


class ConversationSummary(BaseModel):
    id: str
    title: str
    mode: ChatMode = ChatMode.AUTO
    message_count: int = 0
    created_at: str
    updated_at: str


class ConversationDetail(BaseModel):
    id: str
    title: str
    mode: ChatMode = ChatMode.AUTO
    messages: List[ChatMessage] = Field(default_factory=list)
    created_at: str
    updated_at: str


class CreateConversationRequest(BaseModel):
    title: Optional[str] = "New Chat"
    mode: ChatMode = ChatMode.AUTO


class RenameConversationRequest(BaseModel):
    title: str
