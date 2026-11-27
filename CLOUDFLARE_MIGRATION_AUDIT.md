# AskDoc — Cloudflare Migration Audit

**Author**: Senior Full-Stack Developer & Cloudflare Architect  
**Project**: AskDoc AI-Powered PDF RAG Assistant  
**Date**: November 2026  
**Status**: Completed Audit & Roadmap  

---

## 1. Executive Summary

This audit assesses the existing AskDoc repository to formulate a zero-downtime, non-destructive migration to Cloudflare's serverless edge infrastructure (Workers, D1, R2, Vectorize, and Static Assets). 

The application currently operates as a dual-tier system:
1. **Frontend**: React 19 + Vite 8 SPA styled with Tailwind CSS 4, utilizing full-page responsive layouts, rich Markdown rendering with DOMPurify, and real-time Server-Sent Events (SSE) streaming.
2. **Backend**: Node.js/Express (`server.ts`) acting as the active production server, with an archived Python/FastAPI prototype in `backend/`. The active Express server manages PDF parsing (`pdf-parse`), DOCX extraction (`mammoth`), Gemini embeddings & chat generation (`@google/genai`), in-memory SQLite conversation storage, and hybrid BM25 + vector search.

All existing UI/UX elements, anti-hallucination controls, citation formats, and streaming capabilities will be 100% preserved during the migration to Cloudflare.

---

## 2. Inventory of Existing Codebase & Architecture

### 2.1 Frontend Assets (`src/`)
- **`App.tsx`**: Main controller handling view state (`landing` vs `chat`), document loading, conversation sessions, quick uploads, and SSE event streaming.
- **`components/LandingPage.tsx`**: Approved modern SaaS landing page featuring AskDoc branding, "Your PDF, Your AI Assistant" hero, interactive laptop preview, drag-and-drop ingestion, and animated progress bars.
- **`components/SimpleChatView.tsx`**: Full-page chat workspace (100dvh) featuring a sticky 3-button navbar (`Home`, `Upload PDF`, `New Chat`), active document badge, dynamic document-tailored suggested questions, streaming chat bubbles, verified citation badges, and auto-expanding composer.
- **`components/MarkdownRenderer.tsx`**: GFM parser (`marked`) with DOMPurify sanitization, generating bold headings (`## **Title**`), formatted lists, and responsive tables (`.table-container`).

### 2.2 Active Backend Engine (`server.ts`)
- **Web Server**: Express.js listening on port 3000, serving API endpoints and mounting Vite dev middleware or `dist/` static files.
- **Document Ingestion**:
  - `multer` handles file uploads in memory.
  - `pdf-parse` extracts page-wise PDF text.
  - `mammoth` extracts DOCX paragraphs and headings.
  - Recursive chunking splits text with page attribution.
- **Vector Storage & Embeddings**:
  - Google Gemini embeddings (`gemini-embedding-001`, 768-dimensional).
  - In-memory vector store with cosine similarity ranking.
- **Sparse Retrieval**:
  - TypeScript BM25 tokenizer with term frequency and inverse document frequency scoring.
- **Hybrid Retrieval**:
  - Reciprocal Rank Fusion (RRF) combining dense semantic vectors and sparse BM25 scores (`1 / (60 + rank)`).
- **LLM Generation**:
  - `@google/genai` calling Gemini models (`gemini-3.5-flash-lite`, `gemini-3.5-flash`, `gemini-3.8-flash`).
  - Strict anti-hallucination system prompt enforcing ground-truth answers with page citations or exact refusal: *"I couldn't find this information in your uploaded PDF."*
- **Persistence**:
  - Local SQLite database `conversations.db` storing conversation metadata and chat message history.

### 2.3 Archived Prototype (`backend/`)
- A Python FastAPI prototype utilizing LangChain, LangGraph, and FastEmbed/Qdrant. 
- *Audit Finding*: The active web application communicates entirely with the TypeScript/Express API (`server.ts`). The Python backend is redundant and will be bypassed in favor of a unified Cloudflare TypeScript Worker.

---

## 3. Cloudflare MCP Server Discovery & Capabilities

### 3.1 Connected MCP Servers
1. **`cloudflare_cloudflare`**:
   - **Endpoint**: `https://mcp.cloudflare.com/mcp`
   - **Authentication**: Connected as `user:83d212c63f40077db5862b2bcee83505` (`dsadevpraveen@gmail.com`)
   - **Account ID**: `73406731ba656397f3e71b00231ad932` (Account: `Dsadevpraveen@gmail.com's Account`)
   - **Available Tools**:
     - `whoami`: Verifies user identity and account connectivity.
     - `search`: Queries OpenAPI specifications across 172 Cloudflare products.
     - `execute`: Executes JavaScript API requests through `cloudflare.request()`.
     - `docs`: Fetches official Cloudflare documentation and architectural guides.
     - `submit_feedback`: Developer feedback channel.

### 3.2 CLI Capabilities
- **Wrangler CLI**: `v4.168.0` installed locally, capable of local emulation (`wrangler dev`), asset bundling, secret management, and edge deployments.
- **Cloudflare CLI (`cf`)**: Recommended beta CLI for OpenAPI command generation.

---

## 4. API Surface & Contract Mapping

| Existing Express Endpoint | Method | Request Body / Params | Target Cloudflare Worker Implementation |
|---|---|---|---|
| `/api/health` | `GET` | None | Worker endpoint checking D1, R2, and Vectorize bindings |
| `/api/documents/upload` | `POST` | `multipart/form-data` (`files`) | Worker `request.formData()`, file stored in R2, chunk metadata in D1, embeddings in Vectorize |
| `/api/documents` | `GET` | None | D1 query: `SELECT * FROM documents ORDER BY created_at DESC` |
| `/api/chat` | `POST` | JSON (`query, mode, conversation_id, filter_doc_ids, top_k, alpha`) | Worker RAG pipeline returning JSON `{ answer, citations, agentSteps }` |
| `/api/chat/stream` | `POST` | JSON (same as `/api/chat`) | Worker streaming response via `TransformStream` / `ReadableStream` SSE |

---

## 5. Free-Tier Compliance & Resource Strategy

All provisioned resources strictly adhere to Cloudflare's Free-Tier allowances:
- **Cloudflare Workers**: 100,000 requests/day (Free).
- **Workers Static Assets**: Free global edge hosting for the compiled React SPA.
- **Cloudflare D1**: 5 Million read units/day, 100,000 write units/day, 5 GB storage limit (Free).
- **Cloudflare R2**: 10 GB storage/month, 1M Class A operations/month, 10M Class B operations/month (Free, zero egress fees).
- **Cloudflare Vectorize**: 30 Million queried vector dimensions/month, 5 Million stored vector dimensions/month (Free).
- **Google Gemini API**: Free tier Gemini Flash & Embedding keys for inference and vector generation.

---

## 6. Migration Risk Assessment & Mitigation

| Risk | Severity | Mitigation Strategy |
|---|---|---|
| PDF parsing inside V8 Workers sandbox | High | Use lightweight V8-compatible pure JavaScript PDF text parser (`pdfjs-dist/legacy/build/pdf` or optimized stream parser) that does not depend on Node native C++ bindings. |
| Streaming latency & SSE connection timeouts | Medium | Implement standard Web API `TransformStream` and `TextEncoder` on Cloudflare Workers for SSE event streaming. |
| Vector dimension mismatch | Medium | Configure Cloudflare Vectorize index with dimensions = 768 and metric = `cosine` matching Gemini `gemini-embedding-001`. |
| Breaking existing local development | Low | Retain `server.ts` and Express backend completely intact; build Cloudflare Worker in a parallel directory/entrypoint (`worker/index.ts` + `wrangler.jsonc`). |
