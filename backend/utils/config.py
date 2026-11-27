import os
from typing import Optional
from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    """
    Application configuration loaded from environment variables and .env file.
    """
    model_config = SettingsConfigDict(
        env_file=".env",
        env_file_encoding="utf-8",
        extra="ignore"
    )

    # API Keys & Endpoints
    GEMINI_API_KEY: str = ""
    GENERAL_CHAT_MODEL: str = "gemini-3.8-flash"
    RAG_CHAT_MODEL: str = "gemini-3.8-flash"
    GEMINI_MODEL: str = "gemini-3.8-flash"
    GEMINI_EMBEDDING_MODEL: str = "gemini-embedding-001"
    SQLITE_DB_PATH: str = os.getenv("SQLITE_DB_PATH", "/data/conversations.db" if os.path.exists("/data") else "conversations.db")
    NVIDIA_API_KEY: str = ""
    NVIDIA_MODEL: str = "nvidia/nemotron-3-nano-omni-30b-a3b-reasoning"

    # Qdrant Vector Store
    QDRANT_URL: Optional[str] = None  # None indicates local disk / in-memory storage
    QDRANT_API_KEY: Optional[str] = None
    QDRANT_COLLECTION: str = "synthetix_rag_knowledge"
    QDRANT_PATH: str = os.getenv("QDRANT_PATH", "/data/qdrant_storage" if os.path.exists("/data") else "./qdrant_storage")

    # RAG & Chunking Parameters
    DEFAULT_CHUNK_SIZE: int = 600
    DEFAULT_CHUNK_OVERLAP: int = 120
    DEFAULT_TOP_K: int = 5
    HYBRID_ALPHA: float = 0.5  # Weight between Dense (1.0) and Sparse BM25 (0.0)
    MIN_SIMILARITY_SCORE: float = 0.45
    MAX_AGENT_RETRIES: int = 2

    # Server Config
    HOST: str = "0.0.0.0"
    PORT: int = int(os.getenv("PORT", "8000"))
    DEBUG: bool = False

    def ensure_storage_directories(self) -> None:
        """Ensures directories for SQLite database and local Qdrant storage exist."""
        db_dir = os.path.dirname(os.path.abspath(self.SQLITE_DB_PATH))
        if db_dir:
            os.makedirs(db_dir, exist_ok=True)
        if not self.QDRANT_URL and self.QDRANT_PATH:
            os.makedirs(os.path.abspath(self.QDRANT_PATH), exist_ok=True)


settings = Settings()
settings.ensure_storage_directories()
