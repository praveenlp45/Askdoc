// worker/routes/chat.ts
import { Hono } from 'hono';
import { streamSSE } from 'hono/streaming';
import { executeRAG } from '../services/rag';
import { executeGeneralChat } from '../services/generalChat';
import type { Env } from '../index';

export const chatRouter = new Hono<{ Bindings: Env }>();

// GET /api/conversations - List conversations
chatRouter.get('/conversations', async (c) => {
  if (!c.env.DB) return c.json({ conversations: [] });

  const rows = await c.env.DB.prepare(
    'SELECT id, title, created_at, updated_at FROM conversations ORDER BY updated_at DESC'
  ).all();

  return c.json({ conversations: rows.results || [] });
});

// POST /api/conversations - Create a new conversation
chatRouter.post('/conversations', async (c) => {
  const { title } = ((await c.req.json().catch(() => ({}))) as any) || {};
  const convId = `conv-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
  const convTitle = title || 'New Conversation';

  if (c.env.DB) {
    await c.env.DB.prepare(
      'INSERT INTO conversations (id, title) VALUES (?, ?)'
    ).bind(convId, convTitle).run();
  }

  return c.json({ id: convId, title: convTitle, created_at: new Date().toISOString() }, 201);
});

// PATCH /api/conversations/:id - Rename a conversation
chatRouter.patch('/conversations/:id', async (c) => {
  const convId = c.req.param('id');
  const { title } = ((await c.req.json().catch(() => ({}))) as any) || {};

  if (!title) return c.json({ error: 'Title is required' }, 400);

  if (c.env.DB) {
    await c.env.DB.prepare(
      'UPDATE conversations SET title = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?'
    ).bind(title, convId).run();
  }

  return c.json({ success: true, id: convId, title });
});

// DELETE /api/conversations/:id - Delete conversation and its messages
chatRouter.delete('/conversations/:id', async (c) => {
  const convId = c.req.param('id');

  if (c.env.DB) {
    await c.env.DB.prepare('DELETE FROM messages WHERE conversation_id = ?').bind(convId).run();
    await c.env.DB.prepare('DELETE FROM conversations WHERE id = ?').bind(convId).run();
  }

  return c.json({ success: true, message: `Conversation ${convId} deleted.` });
});

// POST /api/conversations/:id/clear - Clear messages in a conversation
chatRouter.post('/conversations/:id/clear', async (c) => {
  const convId = c.req.param('id');

  if (c.env.DB) {
    await c.env.DB.prepare('DELETE FROM messages WHERE conversation_id = ?').bind(convId).run();
  }

  return c.json({ success: true, message: `Cleared messages for conversation ${convId}.` });
});

// POST /api/chat - Non-streaming chat endpoint
chatRouter.post('/', async (c) => {
  const body = (await c.req.json()) as any;
  const {
    query,
    mode = 'auto',
    conversation_id,
    filter_doc_ids,
  } = body || {};

  if (!query || typeof query !== 'string' || !query.trim()) {
    return c.json({ error: 'Query is required.' }, 400);
  }

  const convId = conversation_id || `conv-${Date.now()}`;
  const apiKey = c.env.GEMINI_API_KEY || '';

  // Determine effective mode
  let resolvedMode: 'general' | 'rag' = mode;
  if (filter_doc_ids && filter_doc_ids.length > 0) {
    resolvedMode = 'rag';
  } else if (mode === 'auto') {
    // Check if any documents exist in D1
    let docCount = 0;
    if (c.env.DB) {
      const res = await c.env.DB.prepare('SELECT COUNT(*) as count FROM documents').first<{ count: number }>();
      docCount = res?.count || 0;
    }
    resolvedMode = docCount > 0 ? 'rag' : 'general';
  }

  // Load recent history from D1
  let history: { role: 'user' | 'assistant'; content: string }[] = [];
  if (c.env.DB) {
    const rows = await c.env.DB.prepare(
      'SELECT role, content FROM messages WHERE conversation_id = ? ORDER BY created_at ASC LIMIT 10'
    ).bind(convId).all();
    history = (rows.results as any) || [];
  }

  let result: {
    answer: string;
    citations?: any[];
    agentSteps: any[];
    latencyMs: number;
  };

  if (resolvedMode === 'general') {
    result = await executeGeneralChat(query, history, apiKey);
  } else {
    result = await executeRAG(query, filter_doc_ids, c.env.DB, c.env.VECTORIZE, apiKey);
  }

  // Persist conversation and messages in D1
  if (c.env.DB) {
    await c.env.DB.prepare(
      'INSERT OR IGNORE INTO conversations (id, title) VALUES (?, ?)'
    ).bind(convId, query.slice(0, 50)).run();

    await c.env.DB.prepare(
      `INSERT INTO messages (id, conversation_id, role, content, mode) VALUES (?, ?, 'user', ?, ?)`
    ).bind(`msg-${Date.now()}`, convId, query, resolvedMode).run();

    await c.env.DB.prepare(
      `INSERT INTO messages (id, conversation_id, role, content, mode, citations_json) VALUES (?, ?, 'assistant', ?, ?, ?)`
    ).bind(
      `asst-${Date.now() + 1}`,
      convId,
      result.answer,
      resolvedMode,
      result.citations ? JSON.stringify(result.citations) : null
    ).run();

    await c.env.DB.prepare(
      'UPDATE conversations SET updated_at = CURRENT_TIMESTAMP WHERE id = ?'
    ).bind(convId).run();
  }

  return c.json({
    answer: result.answer,
    citations: result.citations || [],
    agentSteps: result.agentSteps || [],
    resolved_mode: resolvedMode,
    conversation_id: convId,
    latencyMs: result.latencyMs,
  });
});

// POST /api/chat/stream - Server-Sent Events (SSE) streaming chat endpoint
chatRouter.post('/stream', async (c) => {
  const body = (await c.req.json()) as any;
  const {
    query,
    mode = 'auto',
    conversation_id,
    filter_doc_ids,
  } = body || {};

  if (!query || typeof query !== 'string' || !query.trim()) {
    return c.json({ error: 'Query is required.' }, 400);
  }

  const convId = conversation_id || `conv-${Date.now()}`;
  const apiKey = c.env.GEMINI_API_KEY || '';

  // Determine effective mode
  let resolvedMode: 'general' | 'rag' = mode;
  if (filter_doc_ids && filter_doc_ids.length > 0) {
    resolvedMode = 'rag';
  } else if (mode === 'auto') {
    let docCount = 0;
    if (c.env.DB) {
      const res = await c.env.DB.prepare('SELECT COUNT(*) as count FROM documents').first<{ count: number }>();
      docCount = res?.count || 0;
    }
    resolvedMode = docCount > 0 ? 'rag' : 'general';
  }

  // Load history from D1
  let history: { role: 'user' | 'assistant'; content: string }[] = [];
  if (c.env.DB) {
    const rows = await c.env.DB.prepare(
      'SELECT role, content FROM messages WHERE conversation_id = ? ORDER BY created_at ASC LIMIT 10'
    ).bind(convId).all();
    history = (rows.results as any) || [];
  }

  let result: {
    answer: string;
    citations?: any[];
    agentSteps: any[];
    latencyMs: number;
  };

  if (resolvedMode === 'general') {
    result = await executeGeneralChat(query, history, apiKey);
  } else {
    result = await executeRAG(query, filter_doc_ids, c.env.DB, c.env.VECTORIZE, apiKey);
  }

  // Persist messages in D1
  if (c.env.DB) {
    await c.env.DB.prepare(
      'INSERT OR IGNORE INTO conversations (id, title) VALUES (?, ?)'
    ).bind(convId, query.slice(0, 50)).run();

    await c.env.DB.prepare(
      `INSERT INTO messages (id, conversation_id, role, content, mode) VALUES (?, ?, 'user', ?, ?)`
    ).bind(`msg-${Date.now()}`, convId, query, resolvedMode).run();

    await c.env.DB.prepare(
      `INSERT INTO messages (id, conversation_id, role, content, mode, citations_json) VALUES (?, ?, 'assistant', ?, ?, ?)`
    ).bind(
      `asst-${Date.now() + 1}`,
      convId,
      result.answer,
      resolvedMode,
      result.citations ? JSON.stringify(result.citations) : null
    ).run();

    await c.env.DB.prepare(
      'UPDATE conversations SET updated_at = CURRENT_TIMESTAMP WHERE id = ?'
    ).bind(convId).run();
  }

  return streamSSE(c, async (stream) => {
    // 1. Emit mode & conv ID
    await stream.writeSSE({
      event: 'mode',
      data: JSON.stringify({ mode: resolvedMode, conversation_id: convId }),
    });

    // 2. Emit steps
    for (const step of result.agentSteps) {
      await stream.writeSSE({
        event: 'node_step',
        data: JSON.stringify(step),
      });
      await stream.sleep(15);
    }

    // 3. Emit citations
    await stream.writeSSE({
      event: 'citations',
      data: JSON.stringify(result.citations || []),
    });

    // 4. Stream answer words
    const words = result.answer.split(' ');
    for (let i = 0; i < words.length; i += 3) {
      const chunk = words.slice(i, i + 3).join(' ') + ' ';
      await stream.writeSSE({
        event: 'token',
        data: JSON.stringify({ text: chunk }),
      });
      await stream.sleep(15);
    }

    // 5. Emit done
    await stream.writeSSE({
      event: 'done',
      data: JSON.stringify({
        latencyMs: result.latencyMs,
        resolved_mode: resolvedMode,
        conversation_id: convId,
      }),
    });
  });
});
