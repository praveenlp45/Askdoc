# ========================================================
# Stage 1: Build React + Vite Frontend
# ========================================================
FROM node:20-alpine AS frontend-builder
WORKDIR /app

# Copy dependency specifications and install cleanly
COPY package*.json ./
RUN npm ci

# Copy full frontend source code and build production assets
COPY . .
RUN npm run build

# ========================================================
# Stage 2: Production Python Backend & Runtime
# ========================================================
FROM python:3.11-slim AS production
WORKDIR /app

# Ensure unbuffered logs and bytecode suppression
ENV PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1 \
    PORT=8000 \
    SQLITE_DB_PATH=/data/conversations.db \
    QDRANT_PATH=/data/qdrant_storage

# Install lightweight system dependencies
RUN apt-get update && apt-get install -y --no-install-recommends \
    build-essential \
    curl \
    && rm -rf /var/lib/apt/lists/*

# Install Python production requirements
COPY requirements.txt .
RUN pip install --no-cache-dir -r requirements.txt

# Copy backend source code
COPY backend ./backend

# Copy compiled frontend dist from Stage 1
COPY --from=frontend-builder /app/dist ./dist

# Create persistent storage volume directory
RUN mkdir -p /data

# Expose standard default port
EXPOSE 8000

# Start single-worker Uvicorn (required for embedded local Qdrant)
CMD ["sh", "-c", "uvicorn backend.main:app --host 0.0.0.0 --port ${PORT:-8000} --workers 1"]
