from datetime import datetime
from enum import Enum
from typing import Any, Dict, List, Optional
from pydantic import BaseModel, Field


class DocumentType(str, Enum):
    PDF = "pdf"
    DOCX = "docx"
    TXT = "txt"
    MARKDOWN = "markdown"
    WEBSITE = "website"
    GITHUB = "github"
    CODE = "code"


class DocumentStatus(str, Enum):
    PENDING = "pending"
    PROCESSING = "processing"
    INDEXED = "indexed"
    FAILED = "failed"


class DocumentChunk(BaseModel):
    chunk_id: str
    doc_id: str
    doc_name: str
    doc_type: DocumentType
    text: str
    page_number: Optional[int] = None
    section_title: Optional[str] = None
    token_count: int = 0
    score: Optional[float] = None
    metadata: Dict[str, Any] = Field(default_factory=dict)


class Document(BaseModel):
    id: str
    name: str
    type: DocumentType
    status: DocumentStatus = DocumentStatus.PENDING
    size_bytes: int = 0
    chunk_count: int = 0
    created_at: datetime = Field(default_factory=datetime.utcnow)
    updated_at: Optional[datetime] = Field(default_factory=datetime.utcnow)
    source_url: Optional[str] = None
    metadata: Dict[str, Any] = Field(default_factory=dict)
    error_message: Optional[str] = None


class WebsiteIngestRequest(BaseModel):
    url: str
    name: Optional[str] = None
    max_depth: int = Field(default=1, ge=1, le=3)
    chunk_size: Optional[int] = None
    chunk_overlap: Optional[int] = None


class GitHubIngestRequest(BaseModel):
    repo_url: str
    name: Optional[str] = None
    branch: str = "main"
    file_extensions: List[str] = Field(
        default_factory=lambda: [".py", ".ts", ".tsx", ".js", ".jsx", ".md", ".json", ".rs", ".go"]
    )
    max_files: int = Field(default=30, ge=1, le=100)
    chunk_size: Optional[int] = None
    chunk_overlap: Optional[int] = None


class DocumentProcessRequest(BaseModel):
    document_ids: List[str]
    chunk_size: Optional[int] = None
    chunk_overlap: Optional[int] = None


class DocumentListResponse(BaseModel):
    total: int
    documents: List[Document]
