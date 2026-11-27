import os
from contextlib import asynccontextmanager
from pathlib import Path
from fastapi import FastAPI, HTTPException, Request
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse, JSONResponse
from fastapi.staticfiles import StaticFiles
from backend.api.chat import router as chat_router
from backend.api.documents import router as documents_router
from backend.api.health import router as health_router
from backend.utils.config import settings
from backend.utils.logger import configure_logger, get_logger

logger = get_logger(__name__)

# Determine static frontend dist directory
BASE_DIR = Path(__file__).resolve().parent.parent
DIST_DIR = BASE_DIR / "dist"
if not DIST_DIR.exists() and Path("/app/dist").exists():
    DIST_DIR = Path("/app/dist")


@asynccontextmanager
async def lifespan(app: FastAPI):
    # Startup
    configure_logger(debug=settings.DEBUG)
    settings.ensure_storage_directories()
    logger.info(
        "askdoc_server_starting",
        host=settings.HOST,
        port=settings.PORT,
        collection=settings.QDRANT_COLLECTION,
        sqlite_db=settings.SQLITE_DB_PATH,
        qdrant_path=settings.QDRANT_PATH,
        dist_dir=str(DIST_DIR),
        dist_exists=DIST_DIR.exists(),
    )
    yield
    # Shutdown
    logger.info("askdoc_server_stopping")


app = FastAPI(
    title="AskDoc AI — Agentic RAG Platform",
    description="Enterprise Multi-Source Ingestion, Hybrid Dense + Sparse Retrieval, and LangGraph Agent Orchestration API.",
    version="2.0.0",
    lifespan=lifespan,
)

# CORS configuration
app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

# 1. Mount API Routers (Prioritized before static catch-all)
app.include_router(documents_router)
app.include_router(chat_router)
app.include_router(health_router)

# 2. Mount Assets Directory if built
assets_dir = DIST_DIR / "assets"
if assets_dir.exists():
    app.mount("/assets", StaticFiles(directory=str(assets_dir)), name="assets")


# 3. Root Endpoint: Serve Frontend Landing Page or API Info
@app.get("/")
async def root():
    index_file = DIST_DIR / "index.html"
    if index_file.is_file():
        return FileResponse(str(index_file))
    return {
        "service": "AskDoc AI Platform",
        "docs_url": "/docs",
        "status": "operational",
    }


# 4. Global Exception Handler
@app.exception_handler(Exception)
async def global_exception_handler(request: Request, exc: Exception):
    logger.error("unhandled_exception", path=request.url.path, error=str(exc))
    return JSONResponse(
        status_code=500,
        content={"detail": "Internal server error occurred.", "error": str(exc)},
    )


# 5. SPA Fallback Handler for React Router (Must be last)
@app.get("/{full_path:path}")
async def spa_fallback(full_path: str):
    # Never intercept API routes or documentation
    if full_path.startswith("api/") or full_path in ("docs", "redoc", "openapi.json") or full_path.startswith("docs/"):
        raise HTTPException(status_code=404, detail=f"API route /{full_path} not found.")

    # Check if a static file directly in dist exists (e.g. favicon.ico, manifest.json)
    target_file = DIST_DIR / full_path
    if target_file.is_file():
        return FileResponse(str(target_file))

    # SPA Fallback: Serve index.html for client-side routing
    index_file = DIST_DIR / "index.html"
    if index_file.is_file():
        return FileResponse(str(index_file))

    raise HTTPException(status_code=404, detail="Resource not found and frontend dist not built.")


if __name__ == "__main__":
    import uvicorn
    uvicorn.run(
        "backend.main:app",
        host=settings.HOST,
        port=settings.PORT,
        reload=settings.DEBUG,
        workers=1,
    )
