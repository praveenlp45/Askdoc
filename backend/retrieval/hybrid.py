from typing import Dict, List, Optional
from backend.schemas.documents import DocumentChunk
from backend.utils.logger import get_logger

logger = get_logger(__name__)


class HybridRetriever:
    """
    Fuses dense vector results and sparse BM25 results using
    Reciprocal Rank Fusion (RRF) and convex alpha interpolation.
    """

    def __init__(self, rrf_k: int = 60):
        self.rrf_k = rrf_k

    def fuse(
        self,
        dense_results: List[DocumentChunk],
        sparse_results: List[DocumentChunk],
        alpha: float = 0.5,
        top_k: int = 5,
    ) -> List[DocumentChunk]:
        """
        Merges dense and sparse lists.
        alpha = 1.0 -> purely dense
        alpha = 0.0 -> purely sparse
        0 < alpha < 1 -> balanced hybrid
        """
        chunk_map: Dict[str, DocumentChunk] = {}
        rrf_scores: Dict[str, float] = {}

        # Process dense rankings
        for rank, chunk in enumerate(dense_results):
            cid = chunk.chunk_id
            chunk_map[cid] = chunk
            dense_rank_score = 1.0 / (self.rrf_k + rank + 1)
            rrf_scores[cid] = rrf_scores.get(cid, 0.0) + (alpha * dense_rank_score)

        # Process sparse rankings
        for rank, chunk in enumerate(sparse_results):
            cid = chunk.chunk_id
            if cid not in chunk_map:
                chunk_map[cid] = chunk
            sparse_rank_score = 1.0 / (self.rrf_k + rank + 1)
            rrf_scores[cid] = rrf_scores.get(cid, 0.0) + ((1.0 - alpha) * sparse_rank_score)

        # Normalize fused scores to [0.0, 1.0]
        max_rrf = max(rrf_scores.values()) if rrf_scores else 1.0
        fused_list: List[DocumentChunk] = []

        for cid, score in rrf_scores.items():
            normalized = score / max_rrf if max_rrf > 0 else 0.0
            base_chunk = chunk_map[cid]
            updated_chunk = base_chunk.model_copy(
                update={
                    "score": round(normalized, 4),
                    "metadata": {
                        **base_chunk.metadata,
                        "dense_score": getattr(base_chunk, "score", None),
                        "hybrid_rrf_score": round(score, 6),
                    },
                }
            )
            fused_list.append(updated_chunk)

        fused_list.sort(key=lambda x: x.score or 0.0, reverse=True)
        return fused_list[:top_k]
