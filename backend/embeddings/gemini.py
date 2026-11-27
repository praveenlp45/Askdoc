import math
from typing import List, Optional
from google import genai
from google.genai import types
from backend.utils.config import settings
from backend.utils.logger import get_logger

logger = get_logger(__name__)


class GeminiEmbeddingService:
    """
    Generates dense vector embeddings using Google GenAI SDK.
    Supports batching, retries, and dimension verification.
    Strictly forbids pseudo/mock vectors in production.
    """

    def __init__(self, api_key: Optional[str] = None, model: Optional[str] = None):
        self.api_key = (api_key or settings.clean_gemini_api_key).strip("\"' \t\r\n") if (api_key or settings.clean_gemini_api_key) else ""
        raw_model = (model or settings.GEMINI_EMBEDDING_MODEL).strip("\"' \t\r\n")
        self.model = raw_model if raw_model else "gemini-embedding-001"
        self._client: Optional[genai.Client] = None
        if self.api_key:
            self._client = genai.Client(
                api_key=self.api_key,
                http_options={"headers": {"User-Agent": "aistudio-build"}}
            )

    @property
    def client(self) -> genai.Client:
        if not self._client:
            api_key = self.api_key or settings.clean_gemini_api_key
            if not api_key:
                raise ValueError("GEMINI_API_KEY is not configured. Please set GEMINI_API_KEY in your environment or Railway variables.")
            self._client = genai.Client(
                api_key=api_key,
                http_options={"headers": {"User-Agent": "aistudio-build"}}
            )
        return self._client

    async def get_embedding(self, text: str) -> List[float]:
        """
        Embeds a single string query or document chunk.
        """
        embeddings = await self.get_embeddings([text])
        if not embeddings:
            raise RuntimeError(f"Failed to generate embedding for text snippet: {text[:40]}...")
        return embeddings[0]

    async def get_embeddings(self, texts: List[str], batch_size: int = 32) -> List[List[float]]:
        """
        Embeds multiple text strings with batching using Gemini Embeddings API.
        Fails fast if generation fails or returns incompatible dimensions.
        """
        if not texts:
            return []

        all_vectors: List[List[float]] = []
        for i in range(0, len(texts), batch_size):
            batch = texts[i : i + batch_size]
            try:
                embed_config = None
                try:
                    embed_config = types.EmbedContentConfig(output_dimensionality=768)
                except Exception:
                    pass

                try:
                    response = self.client.models.embed_content(
                        model=self.model,
                        contents=batch,
                        config=embed_config,
                    )
                except Exception as model_err:
                    if self.model != "gemini-embedding-001" and any(err_hint in str(model_err).lower() for err_hint in ["404", "not found", "invalid"]):
                        logger.warning("gemini_embedding_fallback_to_001", failed_model=self.model, error=str(model_err))
                        self.model = "gemini-embedding-001"
                        response = self.client.models.embed_content(
                            model=self.model,
                            contents=batch,
                            config=embed_config,
                        )
                    else:
                        raise model_err

                if not response or not response.embeddings:
                    raise RuntimeError(f"Gemini API returned an empty embedding response for batch of size {len(batch)}.")

                for emb in response.embeddings:
                    values = emb.values
                    if len(values) != 768:
                        raise ValueError(f"Incompatible embedding dimensionality: expected 768, got {len(values)}.")
                    all_vectors.append(values)

            except Exception as e:
                logger.error("gemini_embedding_failed", error=str(e), batch_size=len(batch))
                # Never store fake/pseudo embeddings in Qdrant
                raise RuntimeError(f"Gemini embedding generation failed: {e}") from e

        return all_vectors
