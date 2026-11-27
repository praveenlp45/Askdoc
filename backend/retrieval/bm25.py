import re
from typing import Dict, List, Optional, Tuple
from rank_bm25 import BM25Okapi
from backend.schemas.documents import DocumentChunk
from backend.utils.logger import get_logger

logger = get_logger(__name__)


class BM25Index:
    """
    BM25 sparse indexer using Okapi BM25 for lexical matching.
    Supports dynamic corpus updating, score normalization, and doc filtering.
    """

    def __init__(self):
        self.chunks: List[DocumentChunk] = []
        self.tokenized_corpus: List[List[str]] = []
        self.bm25: Optional[BM25Okapi] = None

    @staticmethod
    def tokenize(text: str) -> List[str]:
        """Simple alphanumeric lowercase tokenizer."""
        return re.findall(r"\b\w+\b", text.lower())

    def index_chunks(self, chunks: List[DocumentChunk]) -> None:
        """Adds chunks and rebuilds the BM25 index."""
        self.chunks.extend(chunks)
        new_tokens = [self.tokenize(c.text) for c in chunks]
        self.tokenized_corpus.extend(new_tokens)
        if self.tokenized_corpus:
            self.bm25 = BM25Okapi(self.tokenized_corpus)
            logger.info("bm25_index_updated", total_chunks=len(self.chunks))

    def search(
        self,
        query: str,
        top_k: int = 5,
        filter_doc_ids: Optional[List[str]] = None,
    ) -> List[DocumentChunk]:
        """
        Retrieves top_k document chunks matching the lexical query.
        Normalizes scores to [0.0, 1.0].
        """
        if not self.bm25 or not self.chunks:
            return []

        tokenized_query = self.tokenize(query)
        if not tokenized_query:
            return []

        doc_scores = self.bm25.get_scores(tokenized_query)
        max_score = max(doc_scores) if len(doc_scores) > 0 and max(doc_scores) > 0 else 1.0

        scored_chunks: List[Tuple[float, DocumentChunk]] = []
        for idx, score in enumerate(doc_scores):
            if score <= 0.0:
                continue
            chunk = self.chunks[idx]
            if filter_doc_ids and chunk.doc_id not in filter_doc_ids:
                continue

            # Normalized BM25 score
            normalized_score = min(1.0, float(score / max_score))
            chunk_copy = chunk.model_copy(update={"score": normalized_score})
            scored_chunks.append((normalized_score, chunk_copy))

        scored_chunks.sort(key=lambda x: x[0], reverse=True)
        return [c for _, c in scored_chunks[:top_k]]

    def remove_by_doc_id(self, doc_id: str) -> None:
        """Removes chunks belonging to a deleted document and rebuilds index."""
        retained_chunks = [c for c in self.chunks if c.doc_id != doc_id]
        self.chunks = retained_chunks
        self.tokenized_corpus = [self.tokenize(c.text) for c in self.chunks]
        self.bm25 = BM25Okapi(self.tokenized_corpus) if self.tokenized_corpus else None
        logger.info("bm25_doc_removed", doc_id=doc_id, remaining_chunks=len(self.chunks))
