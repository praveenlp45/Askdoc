# AskDoc — Complete Railway Free-Tier Deployment & Operations Guide

## 1. System Architecture

AskDoc is deployed as a **single consolidated Railway service** optimized specifically for Railway's **Free Tier (512 MB RAM limit)**:

```
┌─────────────────────────────────────────────────────────────┐
│                    Railway Single Service                   │
│                                                             │
│  React 19 + Vite 8 SPA (Compiled to /app/dist)              │
│       │                                                     │
│       ▼                                                     │
│  FastAPI Backend (Async, 1 Uvicorn Worker, Port $PORT)       │
│       │                                                     │
│       ├──► Static & SPA Fallback (/assets/*, /*)            │
│       ├──► API Endpoints (/api/health, /api/documents, ...) │
│       ├──► LangGraph 8-Node Agentic Cyclic Workflow         │
│       ├──► Google Gemini API (Embeddings + Generation)      │
│       ├──► Inverted BM25 Sparse Index (Rebuilt from DB)     │
│       │                                                     │
│       ▼                                                     │
│  Mounted Persistent Storage Volume (/data)                  │
│       ├── SQLite DB (/data/conversations.db)                │
│       │    ├── conversations & messages                     │
│       │    └── documents & document_chunks                  │
│       └── Qdrant Local Engine (/data/qdrant_storage)        │
│            └── Dense vector collection (768-dim cosine)     │
└─────────────────────────────────────────────────────────────┘
```

---

## 2. Key Architectural Decisions for Railway Free Plan

1. **Single Worker (`--workers 1`)**:
   Embedded Qdrant file-locking requires a single process. Multiple workers would corrupt or conflict over local lock files.
2. **Zero Heavy Local ML Models (512 MB RAM Safe)**:
   - Dense embeddings use Google's cloud API (`gemini-embedding-001`).
   - Unused heavy packages (`fastembed`, `onnxruntime`, `streamlit`, `pandas`) are excluded from production dependencies.
3. **SQLite Document & Chunk Persistence**:
   - Raw text chunks and document metadata are stored in `/data/conversations.db`.
   - On container restart, documents and chunks are restored instantly, and BM25 indices are rebuilt in memory without re-embedding vectors or consuming extra memory.
4. **Single Volume Mounting**:
   - One volume mounted at `/data` persists SQLite tables, conversation messages, document records, and Qdrant vector indexes.

---

## 3. Required Railway Environment Variables

Configure these variables in your Railway Project Settings:

| Variable | Recommended Value | Description |
| :--- | :--- | :--- |
| `GEMINI_API_KEY` | *(Your Google Gemini API Key)* | Required for embeddings and answers |
| `GENERAL_CHAT_MODEL` | `gemini-3.8-flash` | Model for direct queries & general chat |
| `RAG_CHAT_MODEL` | `gemini-3.8-flash` | Model for grounded document synthesis |
| `GEMINI_MODEL` | `gemini-3.8-flash` | Default fallback AI model |
| `GEMINI_EMBEDDING_MODEL` | `gemini-embedding-001` | Official 768-dim embedding model |
| `SQLITE_DB_PATH` | `/data/conversations.db` | Path to persistent SQLite database |
| `QDRANT_PATH` | `/data/qdrant_storage` | Path to persistent Qdrant vectors |
| `DEFAULT_CHUNK_SIZE` | `600` | Token/character size per chunk |
| `DEFAULT_CHUNK_OVERLAP` | `120` | Sliding window chunk overlap |
| `DEFAULT_TOP_K` | `5` | Retrieved chunks per search |
| `HYBRID_ALPHA` | `0.5` | 0.5 = 50% Dense (Gemini) + 50% Sparse (BM25) |
| `MIN_SIMILARITY_SCORE` | `0.45` | Minimum cosine threshold to prevent hallucinations |
| `MAX_AGENT_RETRIES` | `2` | LangGraph retry loops before transparent refusal |
| `DEBUG` | `false` | Production logging mode |

*(Note: Railway automatically provides `PORT`. Uvicorn dynamically binds to `0.0.0.0:${PORT:-8000}`)*.

---

## 4. Deployment via Railway CLI (PowerShell)

### Step 1: Install & Login to Railway
```powershell
# Install Railway CLI if not already installed
npm i -g @railway/cli

# Authenticate with Railway
railway login
```

### Step 2: Initialize or Link Project
```powershell
# Within D:\rag
railway init
# Choose "Empty Project" and name it "askdoc"
```

### Step 3: Attach Persistent Volume
```powershell
# Create a volume mounted to /data
railway volume add --mount-path /data
```

### Step 4: Set Environment Variables
```powershell
railway variables set GEMINI_API_KEY="your-api-key-here"
railway variables set GENERAL_CHAT_MODEL="gemini-3.8-flash"
railway variables set RAG_CHAT_MODEL="gemini-3.8-flash"
railway variables set GEMINI_MODEL="gemini-3.8-flash"
railway variables set GEMINI_EMBEDDING_MODEL="gemini-embedding-001"
railway variables set SQLITE_DB_PATH="/data/conversations.db"
railway variables set QDRANT_PATH="/data/qdrant_storage"
railway variables set DEBUG="false"
```

### Step 5: Deploy
```powershell
railway up
```

### Step 6: Generate Public Domain
```powershell
railway domain
```

---

## 5. Deployment via GitHub (Alternative)

1. Push your repository to GitHub:
   ```powershell
   git add .
   git commit -m "feat: complete single-service Railway deployment configuration"
   git push origin main
   ```
2. In the **Railway Dashboard** ([railway.com](https://railway.com)):
   - Click **New Project** → **Deploy from GitHub repo**.
   - Select your repository.
3. Add a **Persistent Volume**:
   - Go to your service card → click **Settings** / **Volumes**.
   - Click **Add Volume**.
   - Mount Path: `/data` (Crucial!).
4. Add **Variables**:
   - Set `GEMINI_API_KEY` and the variables listed in Section 3.
5. Generate Public Domain:
   - Go to **Networking** → **Generate Domain**.

---

## 6. Post-Deployment Verification Checklist

1. **Frontend Landing Page**:
   - Visit `https://your-service.up.railway.app/`.
   - Verify the approved AskDoc landing page loads with the 3D illustration and CTA buttons.
2. **API Health & Documentation**:
   - Visit `https://your-service.up.railway.app/api/health`.
   - Verify response has `"status": "healthy"`, `"service": "Synthetix Intelligence Agentic RAG"` or `"AskDoc"`, and `vector_store` is active.
   - Visit `https://your-service.up.railway.app/docs` to inspect interactive Swagger documentation.
3. **Upload & Chat**:
   - Upload a sample PDF (`Annual_Report.pdf` or test document).
   - Verify text is extracted, chunked, and indexed.
   - Ask a question. Verify real-time SSE streaming response and citations.
4. **Persistence Test**:
   - Restart the Railway service via dashboard (`Redeploy` or `Restart`).
   - Reload the frontend.
   - Verify previously uploaded documents and chat histories are intact.
