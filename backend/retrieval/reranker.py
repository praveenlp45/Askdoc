import re
from typing import List, Optional
from backend.schemas.documents import DocumentChunk
from backend.utils.logger import get_logger

logger = get_logger(__name__)


class Reranker:
    """
    Reranks candidate document chunks based on semantic term overlap,
    exact phrase matches, and contextual relevance.
    """

    def rerank(self, query: str, chunks: List[DocumentChunk], top_k: Optional[int] = None) -> List[DocumentChunk]:
        """
        Calculates cross-attention heuristic score combining original retrieval score,
        query term density, and keyword coverage.
        """
        if not chunks:
            return []

        query_terms = set(re.findall(r"\b\w+\b", query.lower()))
        reranked: List[DocumentChunk] = []

        for chunk in chunks:
            text_lower = chunk.text.lower()
            text_words = re.findall(r"\b\w+\b", text_lower)
            matched_terms = [t for t in query_terms if t in text_lower]

            # Density of matched terms
            coverage = len(matched_terms) / len(query_terms) if query_terms else 1.0
            exact_phrase_bonus = 0.2 if query.lower() in text_lower else 0.0

            base_score = chunk.score or 0.5
            adjusted_score = min(1.0, (base_score * 0.5) + (coverage * 0.3) + exact_phrase_bonus)

            updated_chunk = chunk.model_copy(
                update={
                    "score": round(adjusted_score, 4),
                    "metadata": {
                        **chunk.metadata,
                        "rerank_coverage": round(coverage, 2),
                        "rerank_base_score": base_score,
                    },
                }
            )
            reranked.append(updated_chunk)

        reranked.sort(key=lambda x: x.score or 0.0, reverse=True)
        return reranked[:top_k] if top_k else reranked
