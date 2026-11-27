# AskDoc — Cloudflare Target Architecture

**Architect**: Senior Cloudflare & RAG Systems Architect  
**Target Environment**: Cloudflare Workers + D1 + R2 + Vectorize + Workers Static Assets  
**Version**: 1.0.0  

---

## 1. High-Level Architecture Diagram

```mermaid
flowchart TD
    subgraph Client ["Client Layer (Browser)"]
        UI["React 19 + Vite 8 SPA\n(AskDoc Modern SaaS UI)"]
        Router["App Router\n(Landing Page / Full-Page Chat)"]
        UI --> Router
    end

    subgraph Edge ["Cloudflare Edge Network"]
        StaticAssets["Workers Static Assets\n(Global CDN Caching for /dist)"]
        Worker["Cloudflare Worker API Gateway\n(worker/index.ts)"]

        Router -- "Static Assets (HTML/JS/CSS)" --> StaticAssets
        Router -- "API Requests (/api/*)" --> Worker
    end

    subgraph Storage ["Cloudflare Storage & Data Layer"]
        D1[("Cloudflare D1 SQL\n(askdoc-db)\nMetadata, Chunks, Memory")]
        R2[("Cloudflare R2 Bucket\n(askdoc-documents)\nRaw PDF/DOCX Objects")]
        Vectorize[("Cloudflare Vectorize v2\n(askdoc-index)\n768-dim Cosine Vectors")]
    end

    subgraph External ["External Intelligence Layer"]
        GeminiEmbeddings["Google Gemini Embeddings\n(gemini-embedding-001)"]
        GeminiLLM["Google Gemini Models\n(gemini-3.5-flash-lite / gemini-3.8-flash)"]
    end

    Worker -- "Store & Query SQL" --> D1
    Worker -- "Upload & Read Files" --> R2
    Worker -- "Upsert & Query Vectors" --> Vectorize
    Worker -- "Generate Embeddings" --> GeminiEmbeddings
    Worker -- "Grounded Generation" --> GeminiLLM
```

---

## 2. Resource Specifications & Bindings

### 2.1 Cloudflare Worker Configuration (`wrangler.jsonc`)
```jsonc
{
  "$schema": "node_modules/wrangler/config-schema.json",
  "name": "askdoc-rag",
  "main": "worker/index.ts",
  "compatibility_date": "2026-11-27",
  "compatibility_flags": ["nodejs_compat"],
  "assets": {
    "directory": "./dist",
    "binding": "ASSETS",
    "html_handling": "auto-trailing-slash",
    "not_found_handling": "single-page-application"
  },
  "d1_databases": [
    {
      "binding": "DB",
      "database_name": "askdoc-db",
      "database_id": "<D1_DATABASE_ID>"
    }
  ],
  "r2_buckets": [
    {
      "binding": "BUCKET",
      "bucket_name": "askdoc-documents"
    }
  ],
  "vectorize": [
    {
      "binding": "VECTORIZE",
      "index_name": "askdoc-index"
    }
  ],
  "vars": {
    "ENVIRONMENT": "production"
  }
}
```

---

## 3. Database Schema (`worker/schema.sql`)

Cloudflare D1 relational database handles document metadata, text chunks with page numbers for citations, and conversation sessions:

```sql
-- 1. Document Registry
CREATE TABLE IF NOT EXISTS documents (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  type TEXT NOT NULL,
  size INTEGER NOT NULL,
  page_count INTEGER DEFAULT 1,
  chunk_count INTEGER DEFAULT 0,
  r2_key TEXT NOT NULL,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

-- 2. Document Chunks & Source Text for Citations
CREATE TABLE IF NOT EXISTS document_chunks (
  chunk_id TEXT PRIMARY KEY,
  doc_id TEXT NOT NULL,
  chunk_index INTEGER NOT NULL,
  text TEXT NOT NULL,
  page_number INTEGER,
  section_title TEXT,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY (doc_id) REFERENCES documents (id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_chunks_doc ON document_chunks (doc_id);
CREATE INDEX IF NOT EXISTS idx_chunks_page ON document_chunks (doc_id, page_number);

-- 3. Conversation Sessions
CREATE TABLE IF NOT EXISTS conversations (
  id TEXT PRIMARY KEY,
  title TEXT,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

-- 4. Chat Messages & Citations
CREATE TABLE IF NOT EXISTS messages (
  id TEXT PRIMARY KEY,
  conversation_id TEXT NOT NULL,
  role TEXT NOT NULL,
  content TEXT NOT NULL,
  mode TEXT DEFAULT 'rag',
  citations_json TEXT,
  agent_steps_json TEXT,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY (conversation_id) REFERENCES conversations (id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_messages_conv ON messages (conversation_id, created_at);
```

---

## 4. Ingestion & Retrieval Pipeline

### 4.1 Ingestion Flow
1. **File Upload**: Client sends PDF/DOCX via `POST /api/documents/upload`.
2. **Object Storage**: The Worker saves the binary buffer to R2 (`askdoc-documents/${doc_id}/${fileName}`).
3. **V8 Text Extraction**: Extracts text with page boundaries.
4. **Chunking**: Splits text into 600-token chunks with 100-token overlap, preserving page numbers.
5. **Batch Embedding**: Calls Gemini API (`gemini-embedding-001`) to generate 768-dimensional float32 vectors.
6. **Vectorize Insertion**: Upserts vectors into Cloudflare Vectorize (`id = chunk_id`, `values = vector`, `metadata = { doc_id, page_number }`).
7. **D1 Records**: Inserts document entry and chunk text into D1.

### 4.2 Hybrid Retrieval Flow
1. **Query Processing**: The Worker receives user query.
2. **Dense Vector Search**:
   - Generates query embedding with Gemini.
   - Queries Cloudflare Vectorize (`env.VECTORIZE.query(embedding, { topK: 10, filter: { doc_id: targetDocId } })`).
3. **Sparse Keyword Search**:
   - Executes TypeScript BM25 tokenizer over the target document's chunks in D1.
4. **Reciprocal Rank Fusion (RRF)**:
   - Computes merged score for each candidate:
     $$\text{RRF}(d) = \frac{1}{60 + \text{Rank}_{\text{dense}}(d)} + \frac{1}{60 + \text{Rank}_{\text{sparse}}(d)}$$
5. **Context Assembly**:
   - Top 5 chunks are selected, formatted with source headers: `[Source X: Document.pdf - Page Y]`.
6. **Strict Generation**:
   - Sent to Gemini with strict anti-hallucination instructions.
   - Formatted in clean educational Markdown with bold headings and responsive tables.
   - Streamed back via Server-Sent Events (`text/event-stream`).
