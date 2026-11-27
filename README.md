# Synthetix Intelligence — Advanced Agentic RAG Platform

An enterprise-grade, multi-source Retrieval-Augmented Generation (RAG) platform powered by Google Gemini, LangGraph cyclic state workflows, Qdrant vector storage, and Okapi BM25 sparse retrieval.

---

## Architecture Overview

```
                      +-----------------------------+
                      |       User Query (UI)       |
                      +--------------+--------------+
                                     |
                                     v
                      +-----------------------------+
                      |     1. Query Analyzer       |
                      +--------------+--------------+
                                     |
                                     v
                      +-----------------------------+
                      |     2. Query Rewriter       |<-------------+
                      +--------------+--------------+              |
                                     |                             |
                                     v                             |
                      +-----------------------------+              |
                      |     3. Parallel Retriever   |              |
                      |  - Dense (Qdrant Vectors)   |              |
                      |  - Sparse (Rank-BM25)       |              |
                      +--------------+--------------+              |
                                     |                             |
                                     v                             |
                      +-----------------------------+              |
                      |     4. Hybrid Search        |              |
                      |   Reciprocal Rank Fusion    |              |
                      |   (RRF k=60, Alpha blend)   |              |
                      +--------------+--------------+              |
                                     |                             |
                                     v                             |
                      +-----------------------------+              |
                      |     5. Contextual Reranker  |              |
                      +--------------+--------------+              |
                                     |                             |
                                     v                             |
                      +-----------------------------+              |
                      |    6. Context Validator     |              |
                      |   (Similarity Threshold)    |--[Insufficient, Retries < 2]-+
                      +--------------+--------------+
                                     |
                          [Context Sufficient]
                                     |
                                     v
                      +-----------------------------+
                      |     7. Answer Generator     |
                      |      (Google Gemini)        |
                      +--------------+--------------+
                                     |
                                     v
                      +-----------------------------+
                      |     8. Answer Verifier      |
                      |    (Anti-Hallucination)     |
                      +--------------+--------------+
                                     |
                                     v
                      +-----------------------------+
                      | Response with Page Citations|
                      +-----------------------------+
```

---

## Key Features

1. **Multi-Source Document Ingestion**:
   - PDF (with page-level tracking and metadata preservation)
   - DOCX (extracts paragraphs, headers, and tables)
   - Plain Text (.txt) and Markdown (.md)
   - Live Website URLs (HTML cleaning, markdown conversion)
   - Public GitHub Repositories (recursive tree crawling, code extraction)
   - Duplicate document prevention and per-document deletion.

2. **Advanced RAG Engine**:
   - Intelligent paragraph-aware sliding window chunking.
   - Dense embeddings with Google Gemini (`text-embedding-004` / `gemini-embedding-2`).
   - Qdrant Vector Database (supports local disk persistence and cloud clusters).
   - Rank-BM25 sparse inverted index.
   - Hybrid Retrieval combining dense and sparse results via Reciprocal Rank Fusion (RRF, $k=60$).
   - Contextual Reranker for term density and exact-phrase boosts.

3. **LangGraph Agent Workflow**:
   - 8 specialized nodes:
     - `Query Analyzer`
     - `Query Rewriter`
     - `Retriever`
     - `Hybrid Search`
     - `Reranker`
     - `Context Validator`
     - `Answer Generator`
     - `Answer Verifier`
   - Self-correcting retry loop when retrieved context is insufficient (max retries: 2).
   - Refusal logic that prevents hallucination when knowledge is absent.

4. **Modern UI & Design System ("Synthetix Intelligence")**:
   - Luminous enterprise design with precision glassmorphism.
   - Live LangGraph execution timeline showing latency and status per node.
   - Interactive source citation cards with page numbers and match scores.
   - Export conversation history to CSV.
   - Knowledge base document inspector and manager.

---

## Installation & Setup Instructions

### Prerequisites
- Python 3.10+
- Node.js 18+ (for Web Applet frontend/unified server)
- Google Gemini API Key

### Windows Execution Commands

#### 1. Setup Virtual Environment & Install Dependencies
Open **PowerShell** or **Command Prompt** in the project root:

```powershell
# Create Python virtual environment
python -m venv venv

# Activate virtual environment
# In PowerShell:
.\venv\Scripts\Activate.ps1
# Or in Command Prompt:
.\venv\Scripts\activate.bat

# Install all dependencies
pip install -r requirements.txt
```

#### 2. Configure Environment Variables
Copy `.env.example` to `.env`:
```powershell
copy .env.example .env
```
Open `.env` and set your `GEMINI_API_KEY`:
```ini
GEMINI_API_KEY="your_actual_gemini_api_key_here"
```

#### 3. Start the FastAPI Backend
```powershell
uvicorn backend.main:app --host 0.0.0.0 --port 8000 --reload
```
The FastAPI backend and interactive Swagger documentation will be available at:
- API Root: `http://localhost:8000`
- Swagger UI Docs: `http://localhost:8000/docs`

#### 4. Start the Streamlit Frontend (Alternative 1)
In a separate terminal (with `venv` activated):
```powershell
streamlit run frontend/app.py --server.port 8501
```
Streamlit interface will open at: `http://localhost:8501`

#### 5. Start the Full-Stack Unified Applet (Alternative 2)
```bash
npm install
npm run dev
```
The application runs on `http://localhost:3000` with the complete full-stack web interface and proxying server.

---

## Running Automated Tests

Run the test suite using `pytest`:
```bash
pytest -v
```

Tests include:
- `tests/test_ingestion.py`: Verifies text cleaning, sliding window chunking, and document parsing.
- `tests/test_retrieval.py`: Tests BM25 sparse index, Reciprocal Rank Fusion, and contextual reranker.
- `tests/test_chat.py`: Tests LangGraph cyclic state execution and node transitions.
- `tests/test_api.py`: Validates FastAPI REST endpoints (`/api/health`, `/api/documents`, `/api/chat`).

---

## FastAPI REST Endpoints

| Method | Endpoint | Description |
|---|---|---|
| `GET` | `/api/health` | System telemetry, document count, and Qdrant status |
| `POST` | `/api/documents/upload` | Upload PDF, DOCX, TXT, MD files |
| `POST` | `/api/documents/website` | Ingest and chunk web URL |
| `POST` | `/api/documents/github` | Ingest public GitHub repository |
| `GET` | `/api/documents` | List all indexed documents |
| `GET` | `/api/documents/{id}/chunks` | Inspect chunk metadata and previews |
| `DELETE` | `/api/documents/{id}` | Delete document from vector and BM25 stores |
| `POST` | `/api/chat` | Run 8-node LangGraph Agentic RAG workflow |
| `POST` | `/api/chat/stream` | Server-Sent Events (SSE) streaming endpoint |
