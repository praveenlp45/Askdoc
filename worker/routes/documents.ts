// worker/routes/documents.ts
import { Hono } from 'hono';
import { processUploadedFile, processWebsiteUrl, processGitHubRepo } from '../services/ingestion';
import { getGeminiEmbeddingsBatch } from '../services/gemini';
import type { Env } from '../index';

export const documentsRouter = new Hono<{ Bindings: Env }>();

// GET /api/documents - List all indexed documents
documentsRouter.get('/', async (c) => {
  if (!c.env.DB) {
    return c.json({ documents: [] });
  }

  const rows = await c.env.DB.prepare(
    'SELECT id, name, type, size, page_count, chunk_count, created_at FROM documents ORDER BY created_at DESC'
  ).all();

  return c.json({ documents: rows.results || [] });
});

// GET /api/documents/:id - Get a single document metadata
documentsRouter.get('/:id', async (c) => {
  const docId = c.req.param('id');
  if (!c.env.DB) return c.json({ error: 'Database not bound' }, 500);

  const doc = await c.env.DB.prepare(
    'SELECT id, name, type, size, page_count, chunk_count, created_at FROM documents WHERE id = ?'
  ).bind(docId).first();

  if (!doc) return c.json({ error: 'Document not found' }, 404);
  return c.json(doc);
});

// POST /api/documents/upload - Multipart upload (PDF, DOCX, TXT, MD)
documentsRouter.post('/upload', async (c) => {
  const formData = await c.req.formData();
  const file = formData.get('files') as File | null;

  if (!file) {
    return c.json({ error: 'No file provided in form-data field "files".' }, 400);
  }

  const fileBytes = await file.arrayBuffer();
  const docResult = await processUploadedFile(fileBytes, file.name, file.type || 'application/pdf');

  // 1. Store in R2
  const r2Key = `documents/${docResult.docId}/${docResult.fileName}`;
  if (c.env.BUCKET) {
    await c.env.BUCKET.put(r2Key, fileBytes, {
      httpMetadata: { contentType: docResult.fileType },
    });
  }

  // 2. Index in Vectorize
  const apiKey = c.env.GEMINI_API_KEY;
  if (apiKey && c.env.VECTORIZE && docResult.chunks.length > 0) {
    try {
      const textsToEmbed = docResult.chunks.map((chk) => chk.text);
      const embeddings = await getGeminiEmbeddingsBatch(textsToEmbed, apiKey);

      const vectorsToUpsert = docResult.chunks.map((chk, i) => ({
        id: chk.chunk_id,
        values: embeddings[i],
        metadata: {
          doc_id: docResult.docId,
          page_number: chk.page_number,
        },
      }));

      // Upsert in batches of 50
      for (let i = 0; i < vectorsToUpsert.length; i += 50) {
        await c.env.VECTORIZE.upsert(vectorsToUpsert.slice(i, i + 50));
      }
    } catch (vErr) {
      console.warn('Vectorize upsert error:', vErr);
    }
  }

  // 3. Store in D1
  if (c.env.DB) {
    await c.env.DB.prepare(
      `INSERT INTO documents (id, name, type, size, page_count, chunk_count, r2_key)
       VALUES (?, ?, ?, ?, ?, ?, ?)`
    ).bind(
      docResult.docId,
      docResult.fileName,
      docResult.fileType,
      docResult.size,
      docResult.pageCount,
      docResult.chunks.length,
      r2Key
    ).run();

    if (docResult.chunks.length > 0) {
      const statements = docResult.chunks.map((chk) =>
        c.env.DB.prepare(
          `INSERT INTO document_chunks (chunk_id, doc_id, chunk_index, text, page_number, section_title)
           VALUES (?, ?, ?, ?, ?, ?)`
        ).bind(chk.chunk_id, chk.doc_id, chk.chunk_index, chk.text, chk.page_number, chk.section_title)
      );

      for (let i = 0; i < statements.length; i += 25) {
        await c.env.DB.batch(statements.slice(i, i + 25));
      }
    }
  }

  const responseDoc = {
    id: docResult.docId,
    name: docResult.fileName,
    type: docResult.fileType,
    size: docResult.size,
    page_count: docResult.pageCount,
    chunk_count: docResult.chunks.length,
    created_at: new Date().toISOString(),
  };

  return c.json(responseDoc, 201);
});

// POST /api/documents/ingest-url - Ingest Website URL
documentsRouter.post('/ingest-url', async (c) => {
  const { url } = (await c.req.json()) as { url?: string };
  if (!url) return c.json({ error: 'URL is required.' }, 400);

  const docResult = await processWebsiteUrl(url);

  // Store in R2
  const r2Key = `documents/${docResult.docId}/source.html`;
  if (c.env.BUCKET && docResult.rawBytes) {
    await c.env.BUCKET.put(r2Key, docResult.rawBytes, {
      httpMetadata: { contentType: 'text/html' },
    });
  }

  // Embed and store in Vectorize
  const apiKey = c.env.GEMINI_API_KEY;
  if (apiKey && c.env.VECTORIZE && docResult.chunks.length > 0) {
    try {
      const textsToEmbed = docResult.chunks.map((chk) => chk.text);
      const embeddings = await getGeminiEmbeddingsBatch(textsToEmbed, apiKey);
      const vectorsToUpsert = docResult.chunks.map((chk, i) => ({
        id: chk.chunk_id,
        values: embeddings[i],
        metadata: { doc_id: docResult.docId, page_number: chk.page_number },
      }));
      for (let i = 0; i < vectorsToUpsert.length; i += 50) {
        await c.env.VECTORIZE.upsert(vectorsToUpsert.slice(i, i + 50));
      }
    } catch (vErr) {
      console.warn('Vectorize URL indexing error:', vErr);
    }
  }

  // D1 Record
  if (c.env.DB) {
    await c.env.DB.prepare(
      `INSERT INTO documents (id, name, type, size, page_count, chunk_count, r2_key)
       VALUES (?, ?, ?, ?, ?, ?, ?)`
    ).bind(docResult.docId, docResult.fileName, 'text/html', docResult.size, 1, docResult.chunks.length, r2Key).run();

    if (docResult.chunks.length > 0) {
      const statements = docResult.chunks.map((chk) =>
        c.env.DB.prepare(
          `INSERT INTO document_chunks (chunk_id, doc_id, chunk_index, text, page_number, section_title)
           VALUES (?, ?, ?, ?, ?, ?)`
        ).bind(chk.chunk_id, chk.doc_id, chk.chunk_index, chk.text, chk.page_number, chk.section_title)
      );
      for (let i = 0; i < statements.length; i += 25) {
        await c.env.DB.batch(statements.slice(i, i + 25));
      }
    }
  }

  return c.json({
    id: docResult.docId,
    name: docResult.fileName,
    type: 'text/html',
    size: docResult.size,
    page_count: 1,
    chunk_count: docResult.chunks.length,
    created_at: new Date().toISOString(),
  }, 201);
});

// POST /api/documents/ingest-github - Ingest Public GitHub Repo
documentsRouter.post('/ingest-github', async (c) => {
  const { repo_url } = (await c.req.json()) as { repo_url?: string };
  if (!repo_url) return c.json({ error: 'repo_url is required.' }, 400);

  const docResult = await processGitHubRepo(repo_url);

  // Store in R2
  const r2Key = `documents/${docResult.docId}/README.md`;
  if (c.env.BUCKET && docResult.rawBytes) {
    await c.env.BUCKET.put(r2Key, docResult.rawBytes, {
      httpMetadata: { contentType: 'text/markdown' },
    });
  }

  // Embed and store in Vectorize
  const apiKey = c.env.GEMINI_API_KEY;
  if (apiKey && c.env.VECTORIZE && docResult.chunks.length > 0) {
    try {
      const textsToEmbed = docResult.chunks.map((chk) => chk.text);
      const embeddings = await getGeminiEmbeddingsBatch(textsToEmbed, apiKey);
      const vectorsToUpsert = docResult.chunks.map((chk, i) => ({
        id: chk.chunk_id,
        values: embeddings[i],
        metadata: { doc_id: docResult.docId, page_number: chk.page_number },
      }));
      for (let i = 0; i < vectorsToUpsert.length; i += 50) {
        await c.env.VECTORIZE.upsert(vectorsToUpsert.slice(i, i + 50));
      }
    } catch (vErr) {
      console.warn('Vectorize GitHub indexing error:', vErr);
    }
  }

  // D1 Record
  if (c.env.DB) {
    await c.env.DB.prepare(
      `INSERT INTO documents (id, name, type, size, page_count, chunk_count, r2_key)
       VALUES (?, ?, ?, ?, ?, ?, ?)`
    ).bind(docResult.docId, docResult.fileName, 'text/markdown', docResult.size, 1, docResult.chunks.length, r2Key).run();

    if (docResult.chunks.length > 0) {
      const statements = docResult.chunks.map((chk) =>
        c.env.DB.prepare(
          `INSERT INTO document_chunks (chunk_id, doc_id, chunk_index, text, page_number, section_title)
           VALUES (?, ?, ?, ?, ?, ?)`
        ).bind(chk.chunk_id, chk.doc_id, chk.chunk_index, chk.text, chk.page_number, chk.section_title)
      );
      for (let i = 0; i < statements.length; i += 25) {
        await c.env.DB.batch(statements.slice(i, i + 25));
      }
    }
  }

  return c.json({
    id: docResult.docId,
    name: docResult.fileName,
    type: 'text/markdown',
    size: docResult.size,
    page_count: 1,
    chunk_count: docResult.chunks.length,
    created_at: new Date().toISOString(),
  }, 201);
});

// DELETE /api/documents/:id - Delete Document
documentsRouter.delete('/:id', async (c) => {
  const docId = c.req.param('id');
  if (!c.env.DB) return c.json({ error: 'Database not bound' }, 500);

  // 1. Get r2Key
  const doc = await c.env.DB.prepare('SELECT r2_key FROM documents WHERE id = ?').bind(docId).first<{ r2_key: string }>();

  // 2. Delete from R2
  if (doc?.r2_key && c.env.BUCKET) {
    await c.env.BUCKET.delete(doc.r2_key);
  }

  // 3. Delete from D1 (cascade deletes chunks)
  await c.env.DB.prepare('DELETE FROM document_chunks WHERE doc_id = ?').bind(docId).run();
  await c.env.DB.prepare('DELETE FROM documents WHERE id = ?').bind(docId).run();

  return c.json({ success: true, message: `Document ${docId} deleted successfully.` });
});
