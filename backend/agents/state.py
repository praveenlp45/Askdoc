from typing import Any, Dict, List, Optional, TypedDict
from backend.schemas.chat import AgentStep, Citation
from backend.schemas.documents import DocumentChunk


class AgentState(TypedDict):
    """
    State dictionary passing through the LangGraph agent workflow nodes.
    """
    query: str
    rewritten_query: str
    query_analysis: Dict[str, Any]
    history: List[Dict[str, str]]
    dense_results: List[DocumentChunk]
    sparse_results: List[DocumentChunk]
    retrieved_chunks: List[DocumentChunk]
    reranked_chunks: List[DocumentChunk]
    is_context_sufficient: bool
    validation_reason: str
    answer: str
    citations: List[Citation]
    verification_result: Dict[str, Any]
    retry_count: int
    max_retries: int
    agent_steps: List[AgentStep]
    top_k: int
    alpha: float
    filter_doc_ids: Optional[List[str]]
    request_id: Optional[str]
