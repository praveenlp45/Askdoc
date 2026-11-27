export type DocumentType = 'pdf' | 'docx' | 'txt' | 'markdown' | 'website' | 'github' | 'code';

export interface DocumentRecord {
  id: string;
  name: string;
  type: DocumentType;
  status: 'indexed' | 'processing' | 'failed';
  size_bytes: number;
  chunk_count: number;
  created_at: string;
  source_url?: string;
  metadata?: Record<string, any>;
  error_message?: string;
}

export interface DocumentChunk {
  chunk_id: string;
  doc_id: string;
  doc_name: string;
  doc_type: string;
  text: string;
  page_number?: number;
  section_title?: string;
  token_count: number;
  score?: number;
  metadata?: Record<string, any>;
}

export interface Citation {
  chunk_id: string;
  doc_id: string;
  doc_name: string;
  doc_type: string;
  page_number?: number;
  section_title?: string;
  text_snippet: string;
  relevance_score: number;
  metadata?: Record<string, any>;
}

export type ChatMode = 'general' | 'rag' | 'auto';

export interface ConversationSession {
  id: string;
  title: string;
  mode: ChatMode;
  message_count?: number;
  created_at: string;
  updated_at: string;
}

export interface AgentStep {
  node: string;
  status: 'started' | 'completed' | 'retrying' | 'skipped' | 'failed';
  summary: string;
  duration_ms: number;
  details?: Record<string, any>;
  timestamp: string;
}

export interface ChatMessage {
  id: string;
  role: 'user' | 'assistant';
  content: string;
  mode?: ChatMode | 'hybrid';
  timestamp: string;
  citations?: Citation[];
  agentSteps?: AgentStep[];
  isStreaming?: boolean;
}

export interface EngineHealth {
  status: string;
  service: string;
  version: string;
  documents_indexed: number;
  total_chunks: number;
  gemini_api_key_configured: boolean;
  nvidia_api_key_configured?: boolean;
  sqlite_memory_active?: boolean;
  supported_modes?: string[];
  models: {
    general_chat?: string;
    rag_chat?: string;
    generation: string;
    embeddings: string;
    nvidia_daily_qa?: string;
  };
  vector_store: {
    type: string;
    collection: string;
    status: string;
  };
}

export interface RAGSettings {
  topK: number;
  alpha: number;
  minSimilarity: number;
  maxRetries: number;
  model: string;
  embeddingModel: string;
}
