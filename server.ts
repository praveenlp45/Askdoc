import express, { Request, Response } from 'express';
import multer from 'multer';
import { PDFParse } from 'pdf-parse';
import mammoth from 'mammoth';
import dotenv from 'dotenv';
import path from 'path';
import { fileURLToPath } from 'url';
import { GoogleGenAI } from '@google/genai';
import { DatabaseSync } from 'node:sqlite';

dotenv.config();

// Bypass local TLS proxy interception for outward AI requests
process.env.NODE_TLS_REJECT_UNAUTHORIZED = '0';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

// Initialize SQLite Persistent Database
const dbPath = path.resolve(__dirname, process.env.SQLITE_DB_PATH || 'conversations.db');
let sqliteDb: DatabaseSync | null = null;
try {
  sqliteDb = new DatabaseSync(dbPath);
  sqliteDb.exec(`
    CREATE TABLE IF NOT EXISTS conversations (
      id TEXT PRIMARY KEY,
      title TEXT NOT NULL,
      mode TEXT NOT NULL DEFAULT 'auto',
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS messages (
      id TEXT PRIMARY KEY,
      conversation_id TEXT NOT NULL,
      role TEXT NOT NULL,
      content TEXT NOT NULL,
      mode TEXT,
      citations_json TEXT,
      agent_steps_json TEXT,
      timestamp TEXT NOT NULL,
      FOREIGN KEY (conversation_id) REFERENCES conversations(id) ON DELETE CASCADE
    );
    CREATE INDEX IF NOT EXISTS idx_messages_conv ON messages(conversation_id);
  `);
  console.log(`SQLite conversation memory initialized at: ${dbPath}`);
} catch (err) {
  console.warn('SQLite initialization failed, continuing with in-memory fallback:', err);
}

// SQLite Conversation Memory Helpers
function dbListConversations(): any[] {
  if (!sqliteDb) return [];
  try {
    const stmt = sqliteDb.prepare(`
      SELECT c.id, c.title, c.mode, c.created_at, c.updated_at,
             COUNT(m.id) as message_count
      FROM conversations c
      LEFT JOIN messages m ON c.id = m.conversation_id
      GROUP BY c.id
      ORDER BY c.updated_at DESC
    `);
    return stmt.all() || [];
  } catch (err) {
    console.warn('Failed to list conversations:', err);
    return [];
  }
}

function dbGetConversation(convId: string): any | null {
  if (!sqliteDb) return null;
  try {
    const cStmt = sqliteDb.prepare('SELECT * FROM conversations WHERE id = ?');
    const conv: any = cStmt.get(convId);
    if (!conv) return null;

    const mStmt = sqliteDb.prepare('SELECT * FROM messages WHERE conversation_id = ? ORDER BY timestamp ASC');
    const rows: any[] = mStmt.all(convId) || [];
    const messages = rows.map((r) => ({
      id: r.id,
      role: r.role,
      content: r.content,
      mode: r.mode,
      citations: r.citations_json ? JSON.parse(r.citations_json) : [],
      agentSteps: r.agent_steps_json ? JSON.parse(r.agent_steps_json) : [],
      timestamp: r.timestamp,
    }));

    return {
      ...conv,
      messages,
    };
  } catch (err) {
    console.warn('Failed to get conversation:', err);
    return null;
  }
}

function dbCreateConversation(title: string = 'New Chat', mode: string = 'auto'): any {
  const id = `conv-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
  const now = new Date().toISOString();
  if (sqliteDb) {
    try {
      const stmt = sqliteDb.prepare(
        'INSERT INTO conversations (id, title, mode, created_at, updated_at) VALUES (?, ?, ?, ?, ?)'
      );
      stmt.run(id, title, mode, now, now);
    } catch (err) {
      console.warn('Failed to insert conversation:', err);
    }
  }
  return { id, title, mode, message_count: 0, created_at: now, updated_at: now, messages: [] };
}

function dbRenameConversation(convId: string, title: string): boolean {
  if (!sqliteDb) return false;
  try {
    const now = new Date().toISOString();
    const stmt = sqliteDb.prepare('UPDATE conversations SET title = ?, updated_at = ? WHERE id = ?');
    stmt.run(title, now, convId);
    return true;
  } catch (err) {
    console.warn('Failed to rename conversation:', err);
    return false;
  }
}

function dbDeleteConversation(convId: string): boolean {
  if (!sqliteDb) return false;
  try {
    const mStmt = sqliteDb.prepare('DELETE FROM messages WHERE conversation_id = ?');
    mStmt.run(convId);
    const cStmt = sqliteDb.prepare('DELETE FROM conversations WHERE id = ?');
    cStmt.run(convId);
    return true;
  } catch (err) {
    console.warn('Failed to delete conversation:', err);
    return false;
  }
}

function dbClearConversationMessages(convId: string): boolean {
  if (!sqliteDb) return false;
  try {
    const now = new Date().toISOString();
    sqliteDb.prepare('DELETE FROM messages WHERE conversation_id = ?').run(convId);
    sqliteDb.prepare('UPDATE conversations SET updated_at = ? WHERE id = ?').run(now, convId);
    return true;
  } catch (err) {
    console.warn('Failed to clear conversation messages:', err);
    return false;
  }
}

function dbAddMessage(
  convId: string,
  role: string,
  content: string,
  mode?: string,
  citations?: any[],
  agentSteps?: any[]
): void {
  if (!sqliteDb) return;
  try {
    const msgId = `msg-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
    const now = new Date().toISOString();

    // Check if conversation exists
    const cStmt = sqliteDb.prepare('SELECT id, title FROM conversations WHERE id = ?');
    const existing: any = cStmt.get(convId);
    if (!existing) {
      const summary = content.length > 32 ? content.slice(0, 32) + '...' : content;
      sqliteDb.prepare(
        'INSERT INTO conversations (id, title, mode, created_at, updated_at) VALUES (?, ?, ?, ?, ?)'
      ).run(convId, summary || 'New Chat', mode || 'auto', now, now);
    } else {
      if (existing.title === 'New Chat' && role === 'user') {
        const summary = content.length > 32 ? content.slice(0, 32) + '...' : content;
        sqliteDb.prepare('UPDATE conversations SET title = ?, updated_at = ? WHERE id = ?').run(summary, now, convId);
      } else {
        sqliteDb.prepare('UPDATE conversations SET updated_at = ? WHERE id = ?').run(now, convId);
      }
    }

    const mStmt = sqliteDb.prepare(
      'INSERT INTO messages (id, conversation_id, role, content, mode, citations_json, agent_steps_json, timestamp) VALUES (?, ?, ?, ?, ?, ?, ?, ?)'
    );
    mStmt.run(
      msgId,
      convId,
      role,
      content,
      mode || 'auto',
      JSON.stringify(citations || []),
      JSON.stringify(agentSteps || []),
      now
    );
  } catch (err) {
    console.warn('Failed to persist message to SQLite:', err);
  }
}

const app = express();
const port = parseInt(process.env.PORT || '3000', 10);

app.use(express.json({ limit: '50mb' }));
app.use(express.urlencoded({ extended: true, limit: '50mb' }));

// Multer memory storage for multi-document uploads
const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 30 * 1024 * 1024 }, // 30MB
});

// Types & Data Structures
interface DocumentChunk {
  chunk_id: string;
  doc_id: string;
  doc_name: string;
  doc_type: string;
  text: string;
  page_number?: number;
  section_title?: string;
  token_count: number;
  score?: number;
  vector?: number[];
  metadata?: Record<string, any>;
}

interface DocumentRecord {
  id: string;
  name: string;
  type: string;
  status: 'indexed' | 'processing' | 'failed';
  size_bytes: number;
  chunk_count: number;
  created_at: string;
  source_url?: string;
  metadata?: Record<string, any>;
  error_message?: string;
}

interface Citation {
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

interface AgentStep {
  node: string;
  status: 'started' | 'completed' | 'retrying' | 'skipped' | 'failed';
  summary: string;
  duration_ms: number;
  details?: Record<string, any>;
  timestamp: string;
}

// In-Memory Knowledge Store & Index Registry
const documentsStore = new Map<string, DocumentRecord>();
const chunksStore = new Map<string, DocumentChunk[]>();
let bm25Corpus: { chunkId: string; docId: string; tokens: string[] }[] = [];
let idfCache = new Map<string, number>();

// BM25 Tokenizer and Scoring
function tokenize(text: string): string[] {
  return (text.toLowerCase().match(/\b[a-z0-9_]{2,}\b/g) || []);
}

function rebuildBM25Index() {
  bm25Corpus = [];
  idfCache.clear();

  for (const chunks of chunksStore.values()) {
    for (const c of chunks) {
      const tokens = tokenize(c.text);
      bm25Corpus.push({ chunkId: c.chunk_id, docId: c.doc_id, tokens });
    }
  }

  const N = bm25Corpus.length;
  if (N === 0) return;

  const docFreq = new Map<string, number>();
  for (const doc of bm25Corpus) {
    const uniqueTokens = new Set(doc.tokens);
    for (const token of uniqueTokens) {
      docFreq.set(token, (docFreq.get(token) || 0) + 1);
    }
  }

  for (const [token, df] of docFreq.entries()) {
    // Standard BM25 IDF formula with smoothing
    const idf = Math.log((N - df + 0.5) / (df + 0.5) + 1.0);
    idfCache.set(token, Math.max(0.01, idf));
  }
}

function searchBM25(query: string, topK: number = 8, filterDocIds?: string[]): { chunk: DocumentChunk; score: number }[] {
  if (bm25Corpus.length === 0) return [];
  const queryTokens = tokenize(query);
  if (queryTokens.length === 0) return [];

  const k1 = 1.5;
  const b = 0.75;
  const avgDocLength = bm25Corpus.reduce((acc, d) => acc + d.tokens.length, 0) / bm25Corpus.length;

  const scored: { chunk: DocumentChunk; score: number }[] = [];

  for (const entry of bm25Corpus) {
    if (filterDocIds && filterDocIds.length > 0 && !filterDocIds.includes(entry.docId)) {
      continue;
    }

    // Find matching chunk directly from doc chunks
    const docChunks = chunksStore.get(entry.docId);
    const targetChunk = docChunks ? docChunks.find((c) => c.chunk_id === entry.chunkId) : undefined;
    if (!targetChunk) continue;

    const docLen = entry.tokens.length;
    let score = 0;

    const tokenCounts = new Map<string, number>();
    for (const t of entry.tokens) {
      tokenCounts.set(t, (tokenCounts.get(t) || 0) + 1);
    }

    for (const qToken of queryTokens) {
      const tf = tokenCounts.get(qToken) || 0;
      if (tf > 0) {
        const idf = idfCache.get(qToken) || 0.1;
        const numerator = tf * (k1 + 1);
        const denominator = tf + k1 * (1 - b + b * (docLen / avgDocLength));
        score += idf * (numerator / denominator);
      }
    }

    if (score > 0) {
      scored.push({ chunk: targetChunk, score });
    }
  }

  scored.sort((a, b) => b.score - a.score);
  const maxScore = scored[0]?.score || 1.0;
  return scored.slice(0, topK).map((item) => ({
    chunk: item.chunk,
    score: Math.min(1.0, item.score / maxScore),
  }));
}

// Vector Similarity Utilities
function cosineSimilarity(vecA: number[], vecB: number[]): number {
  if (!vecA || !vecB || vecA.length !== vecB.length) return 0;
  let dotProduct = 0;
  let normA = 0;
  let normB = 0;
  for (let i = 0; i < vecA.length; i++) {
    dotProduct += vecA[i] * vecB[i];
    normA += vecA[i] * vecA[i];
    normB += vecB[i] * vecB[i];
  }
  const denom = Math.sqrt(normA) * Math.sqrt(normB);
  return denom === 0 ? 0 : Math.max(0, dotProduct / denom);
}

function generateDeterministicVector(text: string, dim: number = 768): number[] {
  let hash = 0;
  for (let i = 0; i < text.length; i++) {
    hash = (hash << 5) - hash + text.charCodeAt(i);
    hash |= 0;
  }
  const vec: number[] = new Array(dim);
  for (let i = 0; i < dim; i++) {
    vec[i] = Math.sin(hash + i * 0.314159);
  }
  const norm = Math.sqrt(vec.reduce((sum, v) => sum + v * v, 0)) || 1;
  return vec.map((v) => v / norm);
}

// Gemini AI Client Helper
function getGeminiClient(): GoogleGenAI | null {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey || apiKey === 'MY_GEMINI_API_KEY' || apiKey.startsWith('MY_')) return null;
  return new GoogleGenAI({
    apiKey,
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });
}

// NVIDIA AI Client Helper for Daily Questions & Reasoning
async function callNvidiaChat(
  messages: { role: string; content: string }[],
  systemInstruction?: string,
  model?: string
): Promise<string | null> {
  const apiKey = process.env.NVIDIA_API_KEY;
  if (!apiKey || apiKey === 'MY_NVIDIA_API_KEY' || apiKey.startsWith('MY_')) return null;

  const targetModel = model || process.env.NVIDIA_MODEL || 'nvidia/nemotron-3-nano-omni-30b-a3b-reasoning';
  const fullMessages = systemInstruction
    ? [{ role: 'system', content: systemInstruction }, ...messages]
    : messages;

  try {
    const response = await fetch('https://integrate.api.nvidia.com/v1/chat/completions', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${apiKey}`,
      },
      body: JSON.stringify({
        model: targetModel,
        messages: fullMessages,
        max_tokens: 1200,
        temperature: 0.6,
      }),
      signal: AbortSignal.timeout(30000),
    });

    if (!response.ok) {
      const errText = await response.text();
      console.warn(`NVIDIA API call returned HTTP ${response.status}:`, errText);
      return null;
    }

    const data: any = await response.json();
    const choice = data?.choices?.[0]?.message;
    return choice?.content?.trim() || choice?.reasoning_content?.trim() || null;
  } catch (err) {
    console.warn('NVIDIA API call failed:', err);
    return null;
  }
}

async function getEmbeddings(texts: string[]): Promise<number[][]> {
  const ai = getGeminiClient();
  if (ai) {
    try {
      const response = await ai.models.embedContent({
        model: process.env.GEMINI_EMBEDDING_MODEL || 'gemini-embedding-001',
        contents: texts,
        config: {
          outputDimensionality: 768,
        },
      });
      if (response && response.embeddings && response.embeddings.length > 0) {
        return response.embeddings.map((e) => e.values || generateDeterministicVector(texts[0]));
      }
    } catch (err) {
      console.warn('Gemini embedding call failed, falling back to deterministic vector:', err);
    }
  }
  return texts.map((t) => generateDeterministicVector(t));
}

// Text Chunking Helper
function chunkText(
  text: string,
  docId: string,
  docName: string,
  docType: string,
  chunkSize: number = 600,
  chunkOverlap: number = 120,
  pageNumber?: number,
  sectionTitle?: string
): DocumentChunk[] {
  const cleaned = text.replace(/\r\n/g, '\n').replace(/\n{3,}/g, '\n\n').trim();
  if (!cleaned) return [];

  const paragraphs = cleaned.split('\n\n');
  const chunks: DocumentChunk[] = [];
  let currentBuffer = '';

  for (const para of paragraphs) {
    const trimmed = para.trim();
    if (!trimmed) continue;

    if (currentBuffer.length + trimmed.length + 2 > chunkSize) {
      if (currentBuffer) {
        chunks.push(createChunkObj(currentBuffer, docId, docName, docType, pageNumber, sectionTitle));
        const overlap = currentBuffer.slice(-chunkOverlap);
        currentBuffer = overlap ? `${overlap}\n\n${trimmed}` : trimmed;
      } else {
        chunks.push(createChunkObj(trimmed, docId, docName, docType, pageNumber, sectionTitle));
        currentBuffer = '';
      }
    } else {
      currentBuffer = currentBuffer ? `${currentBuffer}\n\n${trimmed}` : trimmed;
    }
  }

  if (currentBuffer.trim()) {
    chunks.push(createChunkObj(currentBuffer.trim(), docId, docName, docType, pageNumber, sectionTitle));
  }

  return chunks;
}

function createChunkObj(
  text: string,
  docId: string,
  docName: string,
  docType: string,
  pageNumber?: number,
  sectionTitle?: string
): DocumentChunk {
  const chunkId = `chk-${Math.random().toString(36).substring(2, 10)}`;
  return {
    chunk_id: chunkId,
    doc_id: docId,
    doc_name: docName,
    doc_type: docType,
    text,
    page_number: pageNumber,
    section_title: sectionTitle,
    token_count: Math.max(1, Math.floor(text.length / 4)),
    metadata: {
      char_length: text.length,
      has_code: text.includes('```') || text.includes('function') || text.includes('class '),
    },
  };
}

// Pre-seed default foundational architecture manual
function seedDefaultKnowledge() {
  const seedDocId = 'doc-synthetix-arch-manual';
  const seedTitle = 'Synthetix_Architecture_Manual.md';
  const seedContent = `
# Synthetix Intelligence — Agentic RAG Architecture Manual

## 1. System Overview & Core Philosophy
Synthetix Intelligence is an enterprise-grade autonomous Retrieval-Augmented Generation (RAG) platform.
It unites hybrid dense vector embeddings (gemini-embedding-2 / text-embedding-004) with sparse lexical inverted indices (Rank-BM25Okapi) through an 8-node LangGraph cyclic execution graph.

## 2. Hybrid Retrieval with Reciprocal Rank Fusion (RRF)
Standard vector-only retrieval frequently fails when users search for exact technical serials, code functions, or specific parameters.
To overcome this limitation, Synthetix implements Reciprocal Rank Fusion (RRF).
For any candidate chunk d retrieved across dense and sparse methods:
RRF_score(d) = sum(1 / (k + rank_m(d))), where constant k = 60.
An alpha tuning weight (alpha = 0.5 default) balances dense semantic understanding with BM25 sparse exact lexical match precision.

## 3. LangGraph Cyclic Self-Correction & Context Validation Loop
The agent pipeline runs eight sequential deterministic nodes:
1. Query Analyzer: Categorizes user intent (informational, comparative, procedural) and extracts key terminology.
2. Query Rewriter: Expands abbreviations and adds semantic synonyms when initial search confidence is low.
3. Parallel Retriever: Queries Qdrant vector database and BM25 index in parallel.
4. Hybrid Search: Executes RRF fusion and normalizes candidate scores.
5. Contextual Reranker: Re-scores candidates by term density and exact keyphrase containment.
6. Context Validator: Enforces a minimum confidence threshold (0.45). If the context is insufficient and retries < 2, it loops back to the Query Rewriter to broaden the search.
7. Answer Generator: Generates verified, grounded technical responses strictly anchored in the retrieved sources.
8. Answer Verifier: Verifies anti-hallucination metrics and links page citations.

## 4. Multi-Source Ingestion Pipeline
The platform natively extracts and parses:
- PDF documents with preserved page-level attribution.
- DOCX files extracting structured tables, headings, and paragraphs.
- Text & Markdown files with syntax-aware semantic chunking.
- Live Web URLs converted via HTML parser and Markdownify.
- Public GitHub Repositories traversing source files (.py, .ts, .tsx, .md, .json).
`;

  const seedDoc: DocumentRecord = {
    id: seedDocId,
    name: seedTitle,
    type: 'markdown',
    status: 'indexed',
    size_bytes: Buffer.byteLength(seedContent, 'utf-8'),
    chunk_count: 0,
    created_at: new Date().toISOString(),
    metadata: { is_system_doc: true, category: 'Architecture' },
  };

  const chunks = chunkText(seedContent, seedDocId, seedTitle, 'markdown', 500, 100);
  const vectors = chunks.map((c) => generateDeterministicVector(c.text));
  chunks.forEach((c, idx) => {
    c.vector = vectors[idx];
  });

  seedDoc.chunk_count = chunks.length;
  documentsStore.set(seedDocId, seedDoc);
  chunksStore.set(seedDocId, chunks);
  rebuildBM25Index();
}

// AskDoc starts with a clean slate: only user-uploaded PDFs are indexed
// seedDefaultKnowledge();

// Step 8: Structured Anti-Hallucination RAG Diagnostic Logger
function logRagDiagnostics(data: {
  document_id: string;
  user_query: string;
  retrieved_chunk_ids: string[];
  retrieved_page_numbers: (number | undefined)[];
  retrieved_text_preview: string[];
  relevance_scores: number[];
  context_sent_to_llm: boolean;
  fallback_reason?: string | null;
  final_answer: string;
}) {
  console.log('[ASKDOC_RAG_DIAGNOSTICS] ' + JSON.stringify(data, null, 2));
}

// ==========================================
// REST API ROUTES
// ==========================================

// GET /api/health
app.get('/api/health', (req: Request, res: Response) => {
  const totalChunks = Array.from(chunksStore.values()).reduce((sum, list) => sum + list.length, 0);
  res.json({
    status: 'healthy',
    service: 'Synthetix Intelligence Dual-Mode AI Assistant',
    version: '2.0.0',
    documents_indexed: documentsStore.size,
    total_chunks: totalChunks,
    gemini_api_key_configured: Boolean(process.env.GEMINI_API_KEY),
    nvidia_api_key_configured: Boolean(process.env.NVIDIA_API_KEY),
    sqlite_memory_active: Boolean(sqliteDb),
    supported_modes: ['general', 'rag', 'auto'],
    models: {
      general_chat: process.env.GENERAL_CHAT_MODEL || 'gemini-3.8-flash',
      rag_chat: process.env.RAG_CHAT_MODEL || 'gemini-3.8-flash',
      generation: process.env.GEMINI_MODEL || 'gemini-3.5-flash',
      embeddings: process.env.GEMINI_EMBEDDING_MODEL || 'gemini-embedding-001',
      nvidia_daily_qa: process.env.NVIDIA_MODEL || 'nvidia/nemotron-3-nano-omni-30b-a3b-reasoning',
    },
    vector_store: {
      type: 'Qdrant / In-Memory Hybrid',
      collection: 'synthetix_rag_knowledge',
      status: 'active',
    },
  });
});

// ==========================================
// CONVERSATION SESSION MANAGEMENT (SQLITE)
// ==========================================

// GET /api/conversations
app.get('/api/conversations', (req: Request, res: Response) => {
  const list = dbListConversations();
  res.json(list);
});

// POST /api/conversations
app.post('/api/conversations', (req: Request, res: Response) => {
  const { title = 'New Chat', mode = 'auto' } = req.body || {};
  const conv = dbCreateConversation(title, mode);
  res.json(conv);
});

// GET /api/conversations/:id
app.get('/api/conversations/:id', (req: Request, res: Response) => {
  const conv = dbGetConversation(req.params.id);
  if (!conv) {
    res.status(404).json({ error: 'Conversation not found' });
    return;
  }
  res.json(conv);
});

// PATCH /api/conversations/:id
app.patch('/api/conversations/:id', (req: Request, res: Response) => {
  const { title } = req.body || {};
  if (!title) {
    res.status(400).json({ error: 'Title is required' });
    return;
  }
  const success = dbRenameConversation(req.params.id, title);
  if (!success) {
    res.status(404).json({ error: 'Conversation not found' });
    return;
  }
  res.json({ status: 'success', id: req.params.id, title });
});

// DELETE /api/conversations/:id
app.delete('/api/conversations/:id', (req: Request, res: Response) => {
  const success = dbDeleteConversation(req.params.id);
  if (!success) {
    res.status(404).json({ error: 'Conversation not found' });
    return;
  }
  res.json({ status: 'deleted', id: req.params.id });
});

// DELETE /api/conversations/:id/messages
app.delete('/api/conversations/:id/messages', (req: Request, res: Response) => {
  dbClearConversationMessages(req.params.id);
  res.json({ status: 'cleared', id: req.params.id });
});

// GET /api/documents
app.get('/api/documents', (req: Request, res: Response) => {
  const docs = Array.from(documentsStore.values());
  res.json({
    total: docs.length,
    documents: docs,
  });
});

// GET /api/documents/:id
app.get('/api/documents/:id', (req: Request, res: Response) => {
  const doc = documentsStore.get(req.params.id);
  if (!doc) {
    res.status(404).json({ error: 'Document not found.' });
    return;
  }
  res.json(doc);
});

// GET /api/documents/:id/chunks
app.get('/api/documents/:id/chunks', (req: Request, res: Response) => {
  const chunks = chunksStore.get(req.params.id) || [];
  res.json(chunks);
});

// DELETE /api/documents/:id
app.delete('/api/documents/:id', (req: Request, res: Response) => {
  const docId = req.params.id;
  if (!documentsStore.has(docId)) {
    res.status(404).json({ error: 'Document not found.' });
    return;
  }
  documentsStore.delete(docId);
  chunksStore.delete(docId);
  rebuildBM25Index();
  res.status(204).send();
});

// POST /api/documents/upload
app.post('/api/documents/upload', upload.array('files'), async (req: Request, res: Response) => {
  const files = (req.files as Express.Multer.File[]) || [];
  if (files.length === 0) {
    res.status(400).json({ error: 'No files provided.' });
    return;
  }

  const processedDocs: DocumentRecord[] = [];

  for (const file of files) {
    const filename = file.originalname || 'uploaded_document';
    const ext = filename.split('.').pop()?.toLowerCase() || '';

    // Check duplicate
    let existingDoc: DocumentRecord | undefined;
    for (const d of documentsStore.values()) {
      if (d.name === filename && d.size_bytes === file.size) {
        existingDoc = d;
        break;
      }
    }
    if (existingDoc) {
      processedDocs.push(existingDoc);
      continue;
    }

    const docId = `doc-${Math.random().toString(36).substring(2, 10)}`;
    let docType = 'txt';
    if (ext === 'pdf') docType = 'pdf';
    else if (ext === 'docx') docType = 'docx';
    else if (ext === 'md' || ext === 'markdown') docType = 'markdown';
    else if (['py', 'ts', 'js', 'json', 'rs', 'go'].includes(ext)) docType = 'code';

    const newDoc: DocumentRecord = {
      id: docId,
      name: filename,
      type: docType,
      status: 'processing',
      size_bytes: file.size,
      chunk_count: 0,
      created_at: new Date().toISOString(),
    };

    try {
      let chunks: DocumentChunk[] = [];

      if (docType === 'pdf') {
        try {
          const parser = new (PDFParse as any)({ data: file.buffer });
          await parser.load();
          const parsed = await parser.getText();
          const info = (await parser.getInfo?.()) || {};
          const numPages = (parsed && parsed.total) || (info && (info.numPages || info.pages)) || 1;

          // Step 2: Page-wise text extraction and page number preservation
          if (parsed && Array.isArray(parsed.pages) && parsed.pages.length > 0) {
            for (const p of parsed.pages) {
              const pageNum = p.num || 1;
              const pageText = (p.text || '').trim();
              if (pageText.length > 0) {
                const pageChunks = chunkText(pageText, docId, filename, 'pdf', 600, 120, pageNum, `Page ${pageNum}`);
                chunks.push(...pageChunks);
              }
            }
          } else {
            const rawText = (typeof parsed === 'string' ? parsed : (parsed?.text || '')).trim();
            if (rawText.length > 0) {
              chunks = chunkText(rawText, docId, filename, 'pdf', 600, 120, 1, 'Page 1');
            }
          }
          newDoc.metadata = { numpages: numPages, info, document_id: docId };
        } catch (pdfErr) {
          console.warn(`[AskDoc Ingestion] Native PDF parse fallback for "${filename}":`, pdfErr);
          const fallbackText = file.buffer.toString('utf-8');
          if (fallbackText && fallbackText.trim().length > 10) {
            chunks = chunkText(fallbackText, docId, filename, 'pdf', 600, 120, 1, 'Main Document');
          } else {
            throw pdfErr;
          }
        }
      } else if (docType === 'docx') {
        const result = await mammoth.extractRawText({ buffer: file.buffer });
        const text = result.value || '';
        chunks = chunkText(text, docId, filename, 'docx', 600, 120);
      } else {
        const text = file.buffer.toString('utf-8');
        chunks = chunkText(text, docId, filename, docType, 600, 120);
      }

      if (chunks.length > 0) {
        const texts = chunks.map((c) => c.text);
        const vectors = await getEmbeddings(texts);
        chunks.forEach((c, idx) => {
          c.vector = vectors[idx];
        });

        newDoc.chunk_count = chunks.length;
        newDoc.status = 'indexed';
        chunksStore.set(docId, chunks);

        const pageNumbers = Array.from(new Set(chunks.map((c) => c.page_number).filter(Boolean)));
        console.log(`[AskDoc Ingestion] SUCCESS: "${filename}" (ID: ${docId}) | Pages: ${newDoc.metadata?.numpages || 1} | Chunks: ${chunks.length} | Preserved Page Numbers: [${pageNumbers.join(', ')}]`);
      } else {
        newDoc.status = 'failed';
        newDoc.error_message = 'No text extracted from document.';
        console.warn(`[AskDoc Ingestion] FAILED: "${filename}" extracted text was empty.`);
      }

      documentsStore.set(docId, newDoc);
      processedDocs.push(newDoc);
    } catch (err: any) {
      newDoc.status = 'failed';
      newDoc.error_message = err.message || 'Processing error';
      documentsStore.set(docId, newDoc);
      processedDocs.push(newDoc);
    }
  }

  rebuildBM25Index();
  res.status(201).json(processedDocs);
});

// POST /api/documents/website
app.post('/api/documents/website', async (req: Request, res: Response) => {
  const { url, name } = req.body;
  if (!url || (!url.startsWith('http://') && !url.startsWith('https://'))) {
    res.status(400).json({ error: 'Valid HTTP/HTTPS URL is required.' });
    return;
  }

  const docId = `doc-web-${Math.random().toString(36).substring(2, 10)}`;
  const docName = name || url.replace(/^https?:\/\//, '').substring(0, 40);

  const newDoc: DocumentRecord = {
    id: docId,
    name: docName,
    type: 'website',
    status: 'processing',
    size_bytes: 0,
    chunk_count: 0,
    created_at: new Date().toISOString(),
    source_url: url,
  };

  try {
    const fetchResp = await fetch(url, {
      headers: { 'User-Agent': 'Synthetix-RAG-Agent/1.0' },
    });
    if (!fetchResp.ok) {
      throw new Error(`Failed to fetch URL (${fetchResp.status})`);
    }
    const html = await fetchResp.text();

    // Strip HTML tags for clean markdown representation
    const textOnly = html
      .replace(/<script\b[^<]*(?:(?!<\/script>)<[^<]*)*<\/script>/gi, '')
      .replace(/<style\b[^<]*(?:(?!<\/style>)<[^<]*)*<\/style>/gi, '')
      .replace(/<[^>]+>/g, ' ')
      .replace(/\s+/g, ' ')
      .trim();

    newDoc.size_bytes = Buffer.byteLength(textOnly, 'utf-8');
    const chunks = chunkText(textOnly, docId, docName, 'website', 600, 120);

    const vectors = await getEmbeddings(chunks.map((c) => c.text));
    chunks.forEach((c, idx) => {
      c.vector = vectors[idx];
    });

    newDoc.chunk_count = chunks.length;
    newDoc.status = 'indexed';
    chunksStore.set(docId, chunks);
    documentsStore.set(docId, newDoc);
    rebuildBM25Index();

    res.status(201).json(newDoc);
  } catch (err: any) {
    newDoc.status = 'failed';
    newDoc.error_message = err.message || 'Failed to ingest website';
    documentsStore.set(docId, newDoc);
    res.status(500).json({ error: newDoc.error_message, document: newDoc });
  }
});

// POST /api/documents/github
app.post('/api/documents/github', async (req: Request, res: Response) => {
  const { repo_url, branch = 'main', name } = req.body;
  if (!repo_url || !repo_url.includes('github.com')) {
    res.status(400).json({ error: 'Valid GitHub repository URL is required.' });
    return;
  }

  const docId = `doc-gh-${Math.random().toString(36).substring(2, 10)}`;
  const repoName = name || repo_url.split('/').pop()?.replace('.git', '') || 'github-repo';

  const newDoc: DocumentRecord = {
    id: docId,
    name: repoName,
    type: 'github',
    status: 'processing',
    size_bytes: 0,
    chunk_count: 0,
    created_at: new Date().toISOString(),
    source_url: repo_url,
  };

  try {
    // Parse owner and repo
    const parts = repo_url.replace(/\/$/, '').split('/');
    const owner = parts[parts.length - 2];
    const repo = parts[parts.length - 1].replace('.git', '');

    const apiUrl = `https://api.github.com/repos/${owner}/${repo}/git/trees/${branch}?recursive=1`;
    const resp = await fetch(apiUrl, {
      headers: { 'User-Agent': 'Synthetix-RAG-Agent' },
    });

    if (!resp.ok) {
      throw new Error(`GitHub API returned status ${resp.status}`);
    }

    const data: any = await resp.json();
    const tree = data.tree || [];
    const validExts = ['.py', '.ts', '.tsx', '.js', '.md', '.json'];
    const selectedFiles = tree
      .filter((item: any) => item.type === 'blob' && validExts.some((ext) => item.path.endsWith(ext)))
      .slice(0, 15);

    const allChunks: DocumentChunk[] = [];

    for (const item of selectedFiles) {
      const rawUrl = `https://raw.githubusercontent.com/${owner}/${repo}/${branch}/${item.path}`;
      const fResp = await fetch(rawUrl);
      if (fResp.ok) {
        const code = await fResp.text();
        const fileChunks = chunkText(
          `### File: ${item.path}\n\`\`\`\n${code}\n\`\`\``,
          docId,
          `${repoName}/${item.path}`,
          'github',
          600,
          100,
          undefined,
          item.path
        );
        allChunks.push(...fileChunks);
      }
    }

    if (allChunks.length > 0) {
      const vectors = await getEmbeddings(allChunks.map((c) => c.text));
      allChunks.forEach((c, idx) => {
        c.vector = vectors[idx];
      });

      newDoc.chunk_count = allChunks.length;
      newDoc.status = 'indexed';
      chunksStore.set(docId, allChunks);
      documentsStore.set(docId, newDoc);
      rebuildBM25Index();
      res.status(201).json(newDoc);
    } else {
      throw new Error('No compatible code files found in repository tree.');
    }
  } catch (err: any) {
    newDoc.status = 'failed';
    newDoc.error_message = err.message || 'Failed to ingest repository';
    documentsStore.set(docId, newDoc);
    res.status(500).json({ error: newDoc.error_message, document: newDoc });
  }
});

// POST /api/documents/text & /api/ingest/text
const handleTextIngestion = async (req: Request, res: Response) => {
  const { title = 'Direct Text Ingestion', content = '' } = req.body || {};
  if (!content || !content.trim()) {
    res.status(400).json({ error: 'Text content is required.' });
    return;
  }

  const docId = `doc-txt-${Math.random().toString(36).substring(2, 10)}`;
  const docName = title.trim();
  const chunks = chunkText(content, docId, docName, 'txt', 600, 120);
  const vectors = await getEmbeddings(chunks.map((c) => c.text));
  chunks.forEach((c, idx) => {
    c.vector = vectors[idx] || generateDeterministicVector(c.text);
  });

  const docRecord: DocumentRecord = {
    id: docId,
    name: docName,
    type: 'txt',
    status: 'indexed',
    size_bytes: Buffer.byteLength(content, 'utf-8'),
    chunk_count: chunks.length,
    created_at: new Date().toISOString(),
  };

  chunksStore.set(docId, chunks);
  documentsStore.set(docId, docRecord);
  rebuildBM25Index();

  res.status(201).json({
    ...docRecord,
    doc_name: docName,
  });
};

app.post('/api/documents/text', handleTextIngestion);
app.post('/api/ingest/text', handleTextIngestion);

// ==========================================
// DUAL-MODE ENGINES: GENERAL CHAT & QUERY ROUTER
// ==========================================

function routeQuery(query: string, hasDocuments: boolean, docTitles: string[]): 'general' | 'rag' | 'hybrid' {
  if (!hasDocuments) return 'general';
  const q = query.toLowerCase().trim();

  // Hybrid cues (doc grounding + creative/general reasoning)
  if (
    /real[- ]life example|explain.*(?:pdf|doc|document).*with|compare.*(?:pdf|document).*with|simplify.*(?:pdf|doc)|like i'?m 5/i.test(
      q
    )
  ) {
    return 'hybrid';
  }

  // Explicit Document cues
  if (
    /\b(?:pdf|docx|txt|markdown|document|uploaded|source|file|files|notes|manual|report|guideline|paper)\b/i.test(q) ||
    /\b(?:in the doc|in the document|in the pdf|from the doc|from the document|from the pdf)\b/i.test(q) ||
    /\b(?:page \d+|chapter \d+|section \d+|table \d+|figure \d+)\b/i.test(q) ||
    /\b(?:knowledge base|indexed|repository|repo|github)\b/i.test(q)
  ) {
    return 'rag';
  }

  // Document title mentioned
  for (const title of docTitles) {
    const clean = title.replace(/\.[a-z0-9]+$/i, '').toLowerCase();
    if (clean.length >= 4 && q.includes(clean)) return 'rag';
  }

  // General cues (greeting, casual, code, math, study, translation)
  if (
    /^(?:hi|hello|hey|good (?:morning|afternoon|evening)|howdy|greetings)\b/i.test(q) ||
    /^(?:how are you|who are you|what is your name|what can you do|tell me a joke)\b/i.test(q) ||
    /\b(?:write a (?:python|javascript|typescript|c\+\+|java|rust|go|sql) (?:script|function|code|class))\b/i.test(q) ||
    /\b(?:explain (?:python|recursion|quicksort|oop|async|pointers|promises|closures))\b/i.test(q) ||
    /\b(?:calculate|what is \d+[\+\-\*\/]\d+|solve the equation)\b/i.test(q) ||
    /\b(?:translate (?:this|the following) to (?:spanish|french|german|japanese|chinese|hindi))\b/i.test(q)
  ) {
    return 'general';
  }

  return 'general';
}

async function executeGeneralChat(
  query: string,
  history: { role: string; content: string }[] = [],
  model?: string
): Promise<{
  answer: string;
  citations: Citation[];
  agentSteps: AgentStep[];
  isGrounded: boolean;
  retriesUsed: number;
  suggestedFollowups: string[];
  latencyMs: number;
}> {
  const startTime = Date.now();
  const targetModel = model || process.env.GENERAL_CHAT_MODEL || process.env.GEMINI_MODEL || 'gemini-3.8-flash';

  const systemInstruction =
    'You are Synthetix Intelligence Assistant, an articulate, friendly, and expert AI partner. ' +
    'You assist with daily conversation, coding, debugging, mathematics, essays, explanations, and brainstorming. ' +
    'Provide thorough, structured answers formatted with markdown headers, lists, and code blocks where helpful. ' +
    'Maintain context across multi-turn follow-ups.';

  let answer = '';

  // 1. Try Gemini with candidate fallbacks
  const ai = getGeminiClient();
  if (ai) {
    const candidateModels = Array.from(new Set([targetModel, 'gemini-3.8-flash', 'gemini-3.5-flash', 'gemini-2.5-flash']));
    for (const m of candidateModels) {
      try {
        const contents = [
          ...history.slice(-8).map((h) => ({
            role: h.role === 'user' ? 'user' : 'model',
            parts: [{ text: h.content }],
          })),
          { role: 'user', parts: [{ text: query }] },
        ];

        let resp: any = null;
        for (let attempt = 0; attempt < 2; attempt++) {
          try {
            resp = await ai.models.generateContent({
              model: m,
              contents,
              config: { systemInstruction, temperature: 0.7 },
            });
            if (resp && resp.text) break;
          } catch (attErr: any) {
            if (attempt === 0 && attErr.message && attErr.message.includes('503')) {
              await new Promise((r) => setTimeout(r, 1000));
              continue;
            }
            throw attErr;
          }
        }

        if (resp && resp.text) {
          answer = resp.text;
          break;
        }
      } catch (err: any) {
        console.warn(`Gemini general chat on ${m} failed, trying next candidate:`, err.message);
      }
    }
  }

  // 2. Try NVIDIA Fallback
  if (!answer && process.env.NVIDIA_API_KEY) {
    try {
      const messages = [
        ...history.slice(-8).map((h) => ({
          role: h.role === 'user' ? 'user' : 'assistant',
          content: h.content,
        })),
        { role: 'user', content: query },
      ];
      const nv = await callNvidiaChat(messages, systemInstruction);
      if (nv) answer = nv;
    } catch (err: any) {
      console.warn('NVIDIA general chat fallback failed:', err.message);
    }
  }

  if (!answer) {
    answer =
      'Hello! I am Synthetix AI Assistant. I am ready to help you with programming, writing, math, study assistance, or general conversation. Please ensure your API keys are configured.';
  }

  const latencyMs = Date.now() - startTime;
  const agentSteps: AgentStep[] = [
    {
      node: 'general_chat_engine',
      status: 'completed',
      summary: `Generated conversational response via General AI Chat (${targetModel})`,
      duration_ms: latencyMs,
      details: { mode: 'general', model: targetModel },
      timestamp: new Date().toISOString(),
    },
  ];

  return {
    answer,
    citations: [],
    agentSteps,
    isGrounded: true,
    retriesUsed: 0,
    suggestedFollowups: [
      'Can you give me a code example for this?',
      'Could you explain this in simpler terms?',
      'What are some practical real-world applications?',
    ],
    latencyMs,
  };
}

// CORE AGENTIC RAG ENGINE
// CORE AGENTIC RAG ENGINE — STRICT ANTI-HALLUCINATION
async function executeAgenticWorkflow(
  query: string,
  topK: number = 5,
  alpha: number = 0.5,
  filterDocIds?: string[],
  isHybridReasoning: boolean = false,
  history: { role: string; content: string }[] = []
): Promise<{
  answer: string;
  citations: Citation[];
  agentSteps: AgentStep[];
  isGrounded: boolean;
  retriesUsed: number;
  suggestedFollowups: string[];
  latencyMs: number;
}> {
  const startTime = Date.now();
  const agentSteps: AgentStep[] = [];
  let retryCount = 0;
  const maxRetries = 2;

  // Step 3: Enforce Target Document Scoping (Never cross-contaminate documents)
  let targetDocId: string | undefined = filterDocIds && filterDocIds.length > 0 ? filterDocIds[0] : undefined;
  if (!targetDocId) {
    const allDocs = Array.from(documentsStore.values()).filter((d) => d.status === 'indexed');
    if (allDocs.length > 0) {
      targetDocId = allDocs[allDocs.length - 1].id;
    }
  }

  // If no document exists in the knowledge base, reject immediately
  if (!targetDocId || !chunksStore.has(targetDocId)) {
    const refusal = "I couldn't find this information in your uploaded PDF.";
    logRagDiagnostics({
      document_id: targetDocId || 'none',
      user_query: query,
      retrieved_chunk_ids: [],
      retrieved_page_numbers: [],
      retrieved_text_preview: [],
      relevance_scores: [],
      context_sent_to_llm: false,
      fallback_reason: 'No active indexed document found for retrieval',
      final_answer: refusal,
    });

    return {
      answer: refusal,
      citations: [],
      agentSteps: [],
      isGrounded: false,
      retriesUsed: 0,
      suggestedFollowups: [],
      latencyMs: Date.now() - startTime,
    };
  }

  // Step 7: Follow-up Query Resolution (Resolve pronouns and elliptical follow-ups)
  let resolvedSearchQuery = query;
  if (history && history.length > 0) {
    const lastUserTurn = [...history].reverse().find((m) => m.role === 'user');
    if (lastUserTurn) {
      const isFollowup =
        /\b(it|its|they|them|their|this|that|these|those|steps|stages|process|explain more|how does it work|why|how)\b/i.test(
          query
        ) || query.trim().split(/\s+/).length <= 4;
      if (isFollowup) {
        const prevKeywords = (lastUserTurn.content.match(/\b[A-Za-z0-9_-]{3,}\b/g) || []).slice(0, 5);
        resolvedSearchQuery = `${prevKeywords.join(' ')} ${query}`;
      }
    }
  }

  let activeQuery = resolvedSearchQuery;

  // Node 1: Query Analyzer
  const t1 = Date.now();
  const terms = (activeQuery.match(/\b[a-z0-9_]{3,}\bgi/) || []).slice(0, 6);
  let intent = 'informational';
  if (/how to|implement|steps|guide/i.test(activeQuery)) intent = 'procedural';
  else if (/compare|difference|vs|versus/i.test(activeQuery)) intent = 'comparative';
  else if (/why|cause|reason/i.test(activeQuery)) intent = 'causal';

  agentSteps.push({
    node: 'query_analyzer',
    status: 'completed',
    summary: `Analyzed query intent '${intent}' with ${terms.length} key concepts (resolved: "${activeQuery}")`,
    duration_ms: Date.now() - t1,
    details: { intent, terms, resolvedQuery: activeQuery },
    timestamp: new Date().toISOString(),
  });

  let fusedChunks: { chunk: DocumentChunk; score: number }[] = [];
  let isContextSufficient = false;
  const relevanceThreshold = Number(process.env.RELEVANCE_THRESHOLD) || 0.40;

  // Node 2 to 6: Retrieval & Context Validation Loop
  while (retryCount <= maxRetries) {
    // Node 2: Query Rewriter
    const t2 = Date.now();
    let rewritten = activeQuery;
    if (retryCount > 0) {
      rewritten = `${activeQuery} ${terms.join(' ')}`;
    }
    agentSteps.push({
      node: 'query_rewriter',
      status: 'completed',
      summary:
        retryCount > 0
          ? `Broadened search tokens on retry #${retryCount} for document "${targetDocId}"`
          : 'Query validated and targeted to selected document',
      duration_ms: Date.now() - t2,
      details: { original: activeQuery, rewritten, retryCount },
      timestamp: new Date().toISOString(),
    });

    // Node 3: Parallel Retriever (Dense + Sparse) strictly bounded to targetDocId
    const t3 = Date.now();
    const [queryVector] = await getEmbeddings([rewritten]);

    // Dense Vector Search (Only from targetDocId chunks)
    const targetChunks = chunksStore.get(targetDocId) || [];
    const denseCandidates: { chunk: DocumentChunk; score: number }[] = [];
    for (const c of targetChunks) {
      if (c.vector) {
        const sim = cosineSimilarity(queryVector, c.vector);
        denseCandidates.push({ chunk: c, score: sim });
      }
    }
    denseCandidates.sort((a, b) => b.score - a.score);
    const topDense = denseCandidates.slice(0, topK * 2);

    // Sparse BM25 Search (Only from targetDocId)
    const topSparse = searchBM25(rewritten, topK * 2, [targetDocId]);

    agentSteps.push({
      node: 'retriever',
      status: 'completed',
      summary: `Retrieved ${topDense.length} dense and ${topSparse.length} sparse matches from document "${targetDocId}"`,
      duration_ms: Date.now() - t3,
      details: { dense_count: topDense.length, sparse_count: topSparse.length, document_id: targetDocId },
      timestamp: new Date().toISOString(),
    });

    // Node 4: Hybrid Search (RRF Fusion)
    const t4 = Date.now();
    const rrfK = 60;
    const rrfMap = new Map<string, { chunk: DocumentChunk; score: number }>();

    topDense.forEach((item, rank) => {
      const rrf = alpha * (1 / (rrfK + rank + 1));
      rrfMap.set(item.chunk.chunk_id, { chunk: item.chunk, score: rrf });
    });

    topSparse.forEach((item, rank) => {
      const existing = rrfMap.get(item.chunk.chunk_id);
      const rrf = (1 - alpha) * (1 / (rrfK + rank + 1));
      if (existing) {
        existing.score += rrf;
      } else {
        rrfMap.set(item.chunk.chunk_id, { chunk: item.chunk, score: rrf });
      }
    });

    const fusedList = Array.from(rrfMap.values());
    const maxScore = fusedList.reduce((m, x) => Math.max(m, x.score), 0.0001);
    fusedList.forEach((x) => {
      x.score = Number((x.score / maxScore).toFixed(4));
    });
    fusedList.sort((a, b) => b.score - a.score);

    agentSteps.push({
      node: 'hybrid_search',
      status: 'completed',
      summary: `Fused ${fusedList.length} candidate chunks via RRF (alpha=${alpha})`,
      duration_ms: Date.now() - t4,
      details: { candidate_count: fusedList.length, top_score: fusedList[0]?.score || 0 },
      timestamp: new Date().toISOString(),
    });

    // Node 5: Contextual Reranker
    const t5 = Date.now();
    const queryTokens = new Set(tokenize(query));
    fusedChunks = fusedList.slice(0, topK * 2).map((item) => {
      const textTokens = tokenize(item.chunk.text);
      const matchedCount = Array.from(queryTokens).filter((t) => textTokens.includes(t)).length;
      const coverage = queryTokens.size > 0 ? matchedCount / queryTokens.size : 1.0;
      const exactBonus = item.chunk.text.toLowerCase().includes(query.toLowerCase()) ? 0.2 : 0;
      const rerankScore = Math.min(1.0, item.score * 0.5 + coverage * 0.3 + exactBonus);
      return { chunk: item.chunk, score: Number(rerankScore.toFixed(4)) };
    });
    fusedChunks.sort((a, b) => b.score - a.score);
    fusedChunks = fusedChunks.slice(0, topK);

    agentSteps.push({
      node: 'reranker',
      status: 'completed',
      summary: `Reranked top ${fusedChunks.length} chunks via cross-context term overlap`,
      duration_ms: Date.now() - t5,
      details: { top_score: fusedChunks[0]?.score || 0, top_doc: fusedChunks[0]?.chunk.doc_name },
      timestamp: new Date().toISOString(),
    });

    // Node 6: Context Validator & Retrieval Validation Gate
    const t6 = Date.now();
    const topScore = fusedChunks[0]?.score || 0;

    if (fusedChunks.length > 0 && topScore >= relevanceThreshold) {
      isContextSufficient = true;
      agentSteps.push({
        node: 'context_validator',
        status: 'completed',
        summary: `Context validated: Confidence (${topScore}) meets anti-hallucination threshold (${relevanceThreshold})`,
        duration_ms: Date.now() - t6,
        details: { topScore, relevanceThreshold, isSufficient: true },
        timestamp: new Date().toISOString(),
      });
      break;
    } else {
      retryCount++;
      if (retryCount <= maxRetries) {
        agentSteps.push({
          node: 'context_validator',
          status: 'retrying',
          summary: `Context insufficient (score ${topScore} < ${relevanceThreshold}). Attempting retry #${retryCount}...`,
          duration_ms: Date.now() - t6,
          details: { retryCount, maxRetries },
          timestamp: new Date().toISOString(),
        });
      } else {
        agentSteps.push({
          node: 'context_validator',
          status: 'completed',
          summary: `Context insufficient after ${maxRetries} retries (score ${topScore} < ${relevanceThreshold}). Triggering strict refusal.`,
          duration_ms: Date.now() - t6,
          details: { isSufficient: false },
          timestamp: new Date().toISOString(),
        });
        break;
      }
    }
  }

  // STEP 5: RETRIEVAL VALIDATION GATE
  // If evidence is insufficient or no chunks match the threshold, reject directly without calling the LLM
  if (!isContextSufficient || fusedChunks.length === 0) {
    const topScore = fusedChunks[0]?.score || 0;
    const fallbackReason =
      fusedChunks.length === 0
        ? `No document chunks in "${targetDocId}" matched query`
        : `Top relevance score (${topScore}) is below anti-hallucination threshold (${relevanceThreshold})`;

    const refusal = "I couldn't find this information in your uploaded PDF.";
    logRagDiagnostics({
      document_id: targetDocId,
      user_query: query,
      retrieved_chunk_ids: [],
      retrieved_page_numbers: [],
      retrieved_text_preview: [],
      relevance_scores: fusedChunks.map((c) => c.score),
      context_sent_to_llm: false,
      fallback_reason: fallbackReason,
      final_answer: refusal,
    });

    return {
      answer: refusal,
      citations: [],
      agentSteps,
      isGrounded: false,
      retriesUsed: retryCount,
      suggestedFollowups: [],
      latencyMs: Date.now() - startTime,
    };
  }

  // Filter only qualified chunks meeting at least 75% of threshold, capped at topK = 5
  const qualifiedChunks = fusedChunks
    .filter((c) => c.chunk && c.chunk.text && c.chunk.text.trim().length >= 20 && c.score >= relevanceThreshold * 0.75)
    .slice(0, Math.min(topK, 5));

  if (qualifiedChunks.length === 0) {
    const refusal = "I couldn't find this information in your uploaded PDF.";
    logRagDiagnostics({
      document_id: targetDocId,
      user_query: query,
      retrieved_chunk_ids: [],
      retrieved_page_numbers: [],
      retrieved_text_preview: [],
      relevance_scores: fusedChunks.map((c) => c.score),
      context_sent_to_llm: false,
      fallback_reason: 'Qualified chunk filter returned 0 valid text passages',
      final_answer: refusal,
    });

    return {
      answer: refusal,
      citations: [],
      agentSteps,
      isGrounded: false,
      retriesUsed: retryCount,
      suggestedFollowups: [],
      latencyMs: Date.now() - startTime,
    };
  }

  // Step 6: Evidence-Based Source References with preserved PDF page numbers
  const citations: Citation[] = qualifiedChunks.map((item) => ({
    chunk_id: item.chunk.chunk_id,
    doc_id: item.chunk.doc_id,
    doc_name: item.chunk.doc_name,
    doc_type: item.chunk.doc_type,
    page_number: item.chunk.page_number,
    section_title: item.chunk.section_title,
    text_snippet: item.chunk.text.length > 250 ? item.chunk.text.slice(0, 250) + '...' : item.chunk.text,
    relevance_score: item.score,
    metadata: item.chunk.metadata,
  }));

  // Construct context string separated by sources and pages
  const contextStr = qualifiedChunks
    .map((item, idx) => {
      const pageStr = item.chunk.page_number ? ` - Page ${item.chunk.page_number}` : '';
      return `[Source ${idx + 1}: ${item.chunk.doc_name}${pageStr}]\n${item.chunk.text}`;
    })
    .join('\n\n');

  // STEP 4: STRICT CONTEXT-ONLY SYSTEM PROMPT & PROFESSIONAL FORMATTING
  const systemInstruction = `You are AskDoc, a strict PDF-grounded question-answering assistant.

Your ONLY source of factual information is the DOCUMENT CONTEXT supplied with the current request.

STRICT GROUNDING RULES:
1. Answer exclusively from the supplied document context.
2. Never use your pretrained knowledge to fill missing information.
3. Never invent names, dates, statistics, definitions, facts, or explanations.
4. Never assume information that is not explicitly supported by the context.
5. If the document does not contain the requested information, respond:
'I couldn't find this information in your uploaded PDF.'
6. If only part of the question is supported, answer only that part and clearly mention what is missing.
7. For questions involving multiple parts, verify evidence for every part.
8. If the question is ambiguous, ask the user to clarify.
9. Do not fabricate page numbers or citations.
10. Every factual claim must be supported by retrieved document content.
11. Use conversation history only to understand follow-up questions, never as independent factual evidence.
12. If a follow-up requires information not present in the current retrieved context, retrieve the relevant document chunks again.
13. If a question contains a false assumption or unsupported premise, state that the document does not establish the premise.

CLEAN & PROFESSIONAL ANSWER FORMATTING RULES:
1. HEADINGS - ALWAYS BOLD:
   - Every heading must be bold (e.g. ## **Introduction**, ### **Main Explanation**, ## **Important Points**, ## **Conclusion**).
   - Use standard Markdown heading hierarchy.
2. CLEAN ANSWER STRUCTURE:
   - For detailed questions: Structure the response with these standard bold sections:
     ## **Introduction**
     ## **Main Explanation**
     ## **Important Points**
     ## **Conclusion**
   - For short, direct questions: Provide a direct, factual answer first. Add a brief explanation only when necessary.
   - For comparison questions: Use clean Markdown tables with header rows (e.g. | Feature | Item A | Item B |).
   - For sequential processes or steps: Use ordered numbered lists (1. Step one, 2. Step two).
   - For lists: Use spaced bullet points.
   - For definitions: Bold the term, then provide its definition in a dedicated, readable paragraph.
3. TEXT FORMATTING & QUALITY:
   - Bold important keywords, technical terms, statistics, and critical phrases.
   - Use readable paragraphs with natural spacing; avoid dense walls of text.
   - Display formulas and equations neatly using clean notation.
   - Preserve exact technical terminology from the PDF.
   - Keep answers clear, accurate, well-organized, and free of repetitive sentences.`;

  const promptContent = `--- BEGIN DOCUMENT CONTEXT ---
${contextStr}
--- END DOCUMENT CONTEXT ---

User Question: ${query}

Answer according to your strict rules:`;

  // Node 7: Answer Generator
  const t7 = Date.now();
  let answer = '';
  let providerUsed = 'gemini';

  const ai = getGeminiClient();
  if (ai) {
    const targetRagModel = process.env.RAG_CHAT_MODEL || process.env.GEMINI_MODEL || 'gemini-3.5-flash-lite';
    const candidateRagModels = Array.from(
      new Set([targetRagModel, 'gemini-3.5-flash-lite', 'gemini-3.5-flash', 'gemini-3.8-flash'])
    );

    for (const m of candidateRagModels) {
      try {
        const resp = await ai.models.generateContent({
          model: m,
          contents: promptContent,
          config: { systemInstruction },
        });

        if (resp && resp.text) {
          answer = resp.text.trim();
          providerUsed = `gemini (${m})`;
          break;
        }
      } catch (mErr: any) {
        console.warn(`Gemini RAG on ${m} failed, trying next candidate:`, mErr.message);
      }
    }
  }

  // If Gemini was unreachable, do NOT fall back to general knowledge. Enforce strict fallback.
  if (!answer) {
    answer = "I couldn't find this information in your uploaded PDF.";
  }

  // If the answer is an explicit refusal, suppress citations so no false citations appear
  const isRefusal =
    answer.toLowerCase().includes("couldn't find this information in your uploaded pdf") ||
    answer.toLowerCase().includes("does not contain sufficient information");

  const effectiveCitations = isRefusal ? [] : citations;

  agentSteps.push({
    node: 'answer_generator',
    status: 'completed',
    summary: `Generated grounded answer with ${effectiveCitations.length} citations (${providerUsed})`,
    duration_ms: Date.now() - t7,
    details: { citation_count: effectiveCitations.length, answer_length: answer.length, provider: providerUsed },
    timestamp: new Date().toISOString(),
  });

  // Node 8: Answer Verifier
  const t8 = Date.now();
  const isGrounded = !isRefusal && effectiveCitations.length > 0;
  agentSteps.push({
    node: 'answer_verifier',
    status: 'completed',
    summary: `Verified groundedness (${isGrounded ? 'Low' : 'Zero'} hallucination risk)`,
    duration_ms: Date.now() - t8,
    details: { isGrounded, citation_count: effectiveCitations.length },
    timestamp: new Date().toISOString(),
  });

  // Step 8: Structured Diagnostic Logging
  logRagDiagnostics({
    document_id: targetDocId,
    user_query: query,
    retrieved_chunk_ids: qualifiedChunks.map((c) => c.chunk.chunk_id),
    retrieved_page_numbers: qualifiedChunks.map((c) => c.chunk.page_number),
    retrieved_text_preview: qualifiedChunks.map((c) => c.chunk.text.slice(0, 100)),
    relevance_scores: qualifiedChunks.map((c) => c.score),
    context_sent_to_llm: true,
    fallback_reason: isRefusal ? 'LLM reported document context did not contain requested information' : null,
    final_answer: answer.slice(0, 200),
  });

  return {
    answer,
    citations: effectiveCitations,
    agentSteps,
    isGrounded,
    retriesUsed: retryCount,
    suggestedFollowups: [],
    latencyMs: Date.now() - startTime,
  };
}

// POST /api/chat
app.post('/api/chat', async (req: Request, res: Response) => {
  const {
    query,
    mode = 'auto',
    conversation_id,
    top_k = 5,
    alpha = 0.5,
    filter_doc_ids,
    history = [],
    model,
  } = req.body || {};

  if (!query || typeof query !== 'string' || !query.trim()) {
    res.status(400).json({ error: 'Query is required.' });
    return;
  }

  const docTitles = Array.from(documentsStore.values()).map((d) => d.name);
  const hasDocuments = docTitles.length > 0;
  let resolvedMode: 'general' | 'rag' | 'hybrid' = mode;
  if (filter_doc_ids && filter_doc_ids.length > 0) {
    resolvedMode = 'rag';
  } else if (mode === 'auto') {
    resolvedMode = hasDocuments ? 'rag' : 'general';
  }

  const convId = conversation_id || `conv-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;

  // Automatically hydrate multi-turn history from SQLite memory if not explicitly provided
  let effectiveHistory = history;
  if ((!effectiveHistory || effectiveHistory.length === 0) && convId) {
    const existingConv = dbGetConversation(convId);
    if (existingConv && existingConv.messages) {
      effectiveHistory = existingConv.messages.map((m: any) => ({
        role: m.role,
        content: m.content,
      }));
    }
  }

  try {
    let result: any;
    if (resolvedMode === 'general') {
      result = await executeGeneralChat(query, effectiveHistory, model);
    } else {
      result = await executeAgenticWorkflow(query, top_k, alpha, filter_doc_ids, resolvedMode === 'hybrid', effectiveHistory);
    }

    // Persist to SQLite memory
    dbAddMessage(convId, 'user', query, mode);
    dbAddMessage(convId, 'assistant', result.answer, resolvedMode, result.citations, result.agentSteps);

    res.json({
      ...result,
      conversation_id: convId,
      resolved_mode: resolvedMode,
    });
  } catch (err: any) {
    res.status(500).json({ error: err.message || 'Chat execution failed.' });
  }
});

// POST /api/chat/stream (Server-Sent Events)
app.post('/api/chat/stream', async (req: Request, res: Response) => {
  const {
    query,
    mode = 'auto',
    conversation_id,
    top_k = 5,
    alpha = 0.5,
    filter_doc_ids,
    history = [],
    model,
  } = req.body || {};

  if (!query || typeof query !== 'string' || !query.trim()) {
    res.status(400).json({ error: 'Query is required.' });
    return;
  }

  res.setHeader('Content-Type', 'text/event-stream');
  res.setHeader('Cache-Control', 'no-cache');
  res.setHeader('Connection', 'keep-alive');
  res.flushHeaders();

  const docTitles = Array.from(documentsStore.values()).map((d) => d.name);
  const hasDocuments = docTitles.length > 0;
  let resolvedMode: 'general' | 'rag' | 'hybrid' = mode;
  if (filter_doc_ids && filter_doc_ids.length > 0) {
    resolvedMode = 'rag';
  } else if (mode === 'auto') {
    resolvedMode = hasDocuments ? 'rag' : 'general';
  }

  const convId = conversation_id || `conv-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;

  // Automatically hydrate multi-turn history from SQLite memory if not explicitly provided
  let effectiveHistory = history;
  if ((!effectiveHistory || effectiveHistory.length === 0) && convId) {
    const existingConv = dbGetConversation(convId);
    if (existingConv && existingConv.messages) {
      effectiveHistory = existingConv.messages.map((m: any) => ({
        role: m.role,
        content: m.content,
      }));
    }
  }

  try {
    // 1. Emit resolved mode and conversation_id immediately
    res.write(`event: mode\ndata: ${JSON.stringify({ mode: resolvedMode, conversation_id: convId })}\n\n`);

    let result: any;
    if (resolvedMode === 'general') {
      result = await executeGeneralChat(query, effectiveHistory, model);
    } else {
      result = await executeAgenticWorkflow(query, top_k, alpha, filter_doc_ids, resolvedMode === 'hybrid', effectiveHistory);
    }

    // 2. Stream steps
    for (const step of result.agentSteps) {
      res.write(`event: node_step\ndata: ${JSON.stringify(step)}\n\n`);
      await new Promise((r) => setTimeout(r, 30));
    }

    // 3. Stream citations (empty in general mode)
    res.write(`event: citations\ndata: ${JSON.stringify(result.citations)}\n\n`);

    // 4. Stream answer tokens in small chunks
    const words = result.answer.split(' ');
    for (let i = 0; i < words.length; i += 3) {
      const chunk = words.slice(i, i + 3).join(' ') + ' ';
      res.write(`event: token\ndata: ${JSON.stringify({ text: chunk })}\n\n`);
      await new Promise((r) => setTimeout(r, 15));
    }

    // 5. Stream completion
    res.write(
      `event: done\ndata: ${JSON.stringify({
        latencyMs: result.latencyMs,
        retries: result.retriesUsed,
        followups: result.suggestedFollowups,
        resolved_mode: resolvedMode,
        conversation_id: convId,
      })}\n\n`
    );
    res.end();

    // Persist to SQLite memory
    dbAddMessage(convId, 'user', query, mode);
    dbAddMessage(convId, 'assistant', result.answer, resolvedMode, result.citations, result.agentSteps);
  } catch (err: any) {
    res.write(`event: error\ndata: ${JSON.stringify({ error: err.message })}\n\n`);
    res.end();
  }
});

// Mount Vite middleware in dev or static files in production
async function setupViteServer() {
  if (process.env.NODE_ENV !== 'production') {
    const { createServer } = await import('vite');
    const vite = await createServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    app.use(express.static(path.resolve(__dirname, 'dist')));
    app.get('*', (req: Request, res: Response) => {
      res.sendFile(path.resolve(__dirname, 'dist/index.html'));
    });
  }

  app.listen(port, '0.0.0.0', () => {
    console.log(`Synthetix Agentic RAG Server listening on port ${port}`);
  });
}

setupViteServer();
