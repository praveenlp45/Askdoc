import re
from typing import List, Optional
from backend.schemas.chat import ChatMode
from backend.utils.logger import get_logger

logger = get_logger(__name__)


class QueryRouter:
    """
    Intelligent query router for Auto Mode.
    Determines whether a user query requires:
    - GENERAL: General-purpose AI conversation, coding, study, math, writing.
    - RAG: Knowledge base retrieval from uploaded documents.
    - HYBRID: Document context combined with creative or broad general reasoning.
    """

    # Explicit document cues
    DOC_CUES = [
        r"\b(?:pdf|docx|txt|markdown|document|uploaded|source|file|files|notes|manual|report|guideline|paper)\b",
        r"\b(?:in the doc|in the document|in the pdf|from the doc|from the document|from the pdf)\b",
        r"\b(?:according to (?:the|our|my)|what does (?:the|our|my) (?:doc|document|pdf|file))\b",
        r"\b(?:page \d+|chapter \d+|section \d+|table \d+|figure \d+)\b",
        r"\b(?:knowledge base|indexed|repository|repo|github)\b",
    ]

    # Hybrid cues (doc grounding + creative/general reasoning)
    HYBRID_CUES = [
        r"\b(?:real[- ]life example|explain (?:this|the) (?:pdf|doc|document) (?:topic|concept) with)\b",
        r"\b(?:simplify (?:this|the) (?:pdf|doc)|like i'?m 5|eli5)\b",
        r"\b(?:compare (?:the|our|this) (?:pdf|document|architecture) with)\b",
        r"\b(?:based on the (?:doc|document|pdf).*(?:how would you|what if|suggest))\b",
    ]

    # General chat and conversational cues
    GENERAL_CUES = [
        r"^(?:hi|hello|hey|good (?:morning|afternoon|evening)|howdy|greetings)\b",
        r"^(?:how are you|who are you|what is your name|what can you do|tell me a joke)\b",
        r"^(?:thanks|thank you|goodbye|bye|see you|cool|awesome|great job)\b",
        r"\b(?:write a (?:python|javascript|typescript|c\+\+|java|rust|go|sql) (?:script|function|code|class))\b",
        r"\b(?:explain (?:python|recursion|quicksort|oop|async|pointers|promises|closures))\b",
        r"\b(?:calculate|what is \d+[\+\-\*\/]\d+|solve the equation)\b",
        r"\b(?:translate (?:this|the following) to (?:spanish|french|german|japanese|chinese|hindi))\b",
    ]

    def route(
        self,
        query: str,
        has_documents: bool = True,
        document_titles: Optional[List[str]] = None,
    ) -> ChatMode:
        """
        Routes incoming query to the optimal chat mode.
        """
        normalized = query.strip().lower()

        # Rule 1: If user has 0 uploaded documents, route to GENERAL without retrieval
        if not has_documents:
            logger.info("query_routed", mode=ChatMode.GENERAL.value, reason="no_documents_indexed")
            return ChatMode.GENERAL

        # Rule 2: Check for Hybrid Cues
        for pat in self.HYBRID_CUES:
            if re.search(pat, normalized, re.IGNORECASE):
                logger.info("query_routed", mode=ChatMode.HYBRID.value, reason="hybrid_cue_matched", pattern=pat)
                return ChatMode.HYBRID

        # Rule 3: Check for explicit document references
        for pat in self.DOC_CUES:
            if re.search(pat, normalized, re.IGNORECASE):
                logger.info("query_routed", mode=ChatMode.RAG.value, reason="doc_cue_matched", pattern=pat)
                return ChatMode.RAG

        # Rule 4: Check if any uploaded document title or filename is explicitly mentioned
        if document_titles:
            for title in document_titles:
                clean_title = re.sub(r"\.[a-z0-9]+$", "", title.lower())
                if len(clean_title) >= 4 and clean_title in normalized:
                    logger.info("query_routed", mode=ChatMode.RAG.value, reason="document_title_mentioned", title=title)
                    return ChatMode.RAG

        # Rule 5: Check for standard general conversation / universal coding / greetings
        for pat in self.GENERAL_CUES:
            if re.search(pat, normalized, re.IGNORECASE):
                logger.info("query_routed", mode=ChatMode.GENERAL.value, reason="general_cue_matched", pattern=pat)
                return ChatMode.GENERAL

        # Rule 6: If user has uploaded documents, default to RAG retrieval
        if has_documents:
            logger.info("query_routed", mode=ChatMode.RAG.value, reason="documents_available_default_rag")
            return ChatMode.RAG

        # Rule 7: Fallback Default
        logger.info("query_routed", mode=ChatMode.GENERAL.value, reason="default_heuristic")
        return ChatMode.GENERAL


query_router = QueryRouter()
