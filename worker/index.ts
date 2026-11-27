// worker/index.ts
import { Hono } from 'hono';
import { cors } from 'hono/cors';
import { documentsRouter } from './routes/documents';
import { chatRouter } from './routes/chat';

export interface Env {
  DB: D1Database;
  BUCKET: R2Bucket;
  VECTORIZE: VectorizeIndex;
  ASSETS: Fetcher;
  GEMINI_API_KEY?: string;
  ENVIRONMENT?: string;
}

const app = new Hono<{ Bindings: Env }>();

// Enable CORS
app.use('*', cors());

// GET /api/health - Cloudflare Edge Health Check
app.get('/api/health', async (c) => {
  let d1Status = 'disconnected';
  let documentCount = 0;
  let chunkCount = 0;

  try {
    if (c.env.DB) {
      const res = await c.env.DB.prepare('SELECT COUNT(*) as count FROM documents').first<{ count: number }>();
      documentCount = res?.count || 0;
      const chunkRes = await c.env.DB.prepare('SELECT COUNT(*) as count FROM document_chunks').first<{ count: number }>();
      chunkCount = chunkRes?.count || 0;
      d1Status = 'active';
    }
  } catch {
    d1Status = 'uninitialized';
  }

  return c.json({
    status: 'healthy',
    service: 'AskDoc Cloudflare Edge Assistant',
    version: '3.0.0',
    platform: 'Cloudflare Workers (Edge)',
    documents_indexed: documentCount,
    total_chunks: chunkCount,
    gemini_api_key_configured: Boolean(c.env.GEMINI_API_KEY),
    bindings: {
      d1: d1Status,
      r2: c.env.BUCKET ? 'active' : 'missing',
      vectorize: c.env.VECTORIZE ? 'active' : 'missing',
      assets: c.env.ASSETS ? 'active' : 'missing',
    },
    supported_modes: ['general', 'rag', 'auto'],
    models: {
      embeddings: 'gemini-embedding-001',
      generation: 'gemini-3.5-flash-lite',
    },
  });
});

// Mount Document & Chat API Routers
app.route('/api/documents', documentsRouter);
app.route('/api/chat', chatRouter);

// Fallback: Workers Static Assets Gateway (React 19 SPA)
app.all('*', async (c) => {
  if (c.env.ASSETS) {
    return await c.env.ASSETS.fetch(c.req.raw);
  }
  return c.text('AskDoc Cloudflare Worker Active. Static Assets binding missing.', 200);
});

export default app;
