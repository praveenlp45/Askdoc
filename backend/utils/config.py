import os
from typing import Optional
from pydantic_settings import BaseSettings, SettingsConfigDict
from pydantic import field_validator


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
    GENERAL_CHAT_MODEL: str = os.getenv("GENERAL_CHAT_MODEL", "gemini-3.1-flash-lite")
    RAG_CHAT_MODEL: str = os.getenv("RAG_CHAT_MODEL", "gemini-3.1-flash-lite")
    GEMINI_MODEL: str = os.getenv("GEMINI_MODEL", "gemini-3.1-flash-lite")
    GEMINI_EMBEDDING_MODEL: str = os.getenv("GEMINI_EMBEDDING_MODEL", "gemini-embedding-001")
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
    MIN_SIMILARITY_SCORE: float = float(os.getenv("MIN_SIMILARITY_SCORE", "0.20"))
    MAX_AGENT_RETRIES: int = 2

    # Server Config
    HOST: str = "0.0.0.0"
    PORT: int = int(os.getenv("PORT", "8000"))
    DEBUG: bool = False

    @field_validator("GEMINI_API_KEY", mode="before")
    @classmethod
    def clean_api_key(cls, v: str) -> str:
        if isinstance(v, str):
            return v.strip("\"' \t\r\n")
        return v

    @property
    def clean_gemini_api_key(self) -> str:
        return self.GEMINI_API_KEY.strip("\"' \t\r\n") if self.GEMINI_API_KEY else ""

    @property
    def is_remote_qdrant(self) -> bool:
        if not self.QDRANT_URL:
            return False
        return self.QDRANT_URL.strip().lower() not in ["none", "null", ""]

    def ensure_storage_directories(self) -> None:
        """Ensures directories for SQLite database and local Qdrant storage exist."""
        db_dir = os.path.dirname(os.path.abspath(self.SQLITE_DB_PATH))
        if db_dir:
            os.makedirs(db_dir, exist_ok=True)
        if not self.is_remote_qdrant and self.QDRANT_PATH:
            os.makedirs(os.path.abspath(self.QDRANT_PATH), exist_ok=True)


settings = Settings()
settings.ensure_storage_directories()
