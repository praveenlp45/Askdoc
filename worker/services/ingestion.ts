// worker/services/ingestion.ts
import { extractTextFromPdfBuffer } from '../pdfParser';

export interface IngestedChunk {
  chunk_id: string;
  doc_id: string;
  chunk_index: number;
  text: string;
  page_number: number;
  section_title: string;
}

export interface IngestedDocumentResult {
  docId: string;
  fileName: string;
  fileType: string;
  size: number;
  pageCount: number;
  chunks: IngestedChunk[];
  rawBytes?: ArrayBuffer;
}

export function chunkTextPages(
  pages: { pageNumber: number; text: string }[],
  docId: string,
  targetChunkSize: number = 600,
  chunkOverlap: number = 100
): IngestedChunk[] {
  const chunks: IngestedChunk[] = [];
  let chunkIndex = 0;

  for (const page of pages) {
    const rawText = page.text.trim();
    if (!rawText) continue;

    // Split page into paragraphs or sections
    const paragraphs = rawText.split(/\n\s*\n/).filter((p) => p.trim().length > 0);

    let currentChunk = '';
    let currentTitle = '';

    for (const para of paragraphs) {
      const cleanPara = para.trim();
      if (!cleanPara) continue;

      if (!currentTitle) {
        currentTitle = cleanPara.slice(0, 45).replace(/\n/g, ' ');
      }

      if (currentChunk.length + cleanPara.length > targetChunkSize && currentChunk.length > 50) {
        chunks.push({
          chunk_id: `chk-${docId}-${chunkIndex}`,
          doc_id: docId,
          chunk_index: chunkIndex,
          text: currentChunk.trim(),
          page_number: page.pageNumber,
          section_title: currentTitle,
        });
        chunkIndex++;

        // Keep overlap from end of current chunk
        const overlapStart = Math.max(0, currentChunk.length - chunkOverlap);
        currentChunk = currentChunk.slice(overlapStart) + '\n\n' + cleanPara;
        currentTitle = cleanPara.slice(0, 45).replace(/\n/g, ' ');
      } else {
        currentChunk = currentChunk ? currentChunk + '\n\n' + cleanPara : cleanPara;
      }
    }

    if (currentChunk.trim().length > 20) {
      chunks.push({
        chunk_id: `chk-${docId}-${chunkIndex}`,
        doc_id: docId,
        chunk_index: chunkIndex,
        text: currentChunk.trim(),
        page_number: page.pageNumber,
        section_title: currentTitle || 'General Content',
      });
      chunkIndex++;
    }
  }

  return chunks;
}

export async function processUploadedFile(
  fileBytes: ArrayBuffer,
  fileName: string,
  contentType: string
): Promise<IngestedDocumentResult> {
  const docId = `doc-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
  let pages: { pageNumber: number; text: string }[] = [];
  let pageCount = 1;

  if (fileName.toLowerCase().endsWith('.pdf') || contentType.includes('pdf')) {
    const extracted = extractTextFromPdfBuffer(fileBytes);
    pageCount = extracted.pageCount;
    pages = extracted.pages;
  } else if (fileName.toLowerCase().endsWith('.docx')) {
    // Basic XML text extraction for DOCX in Workers
    const textDecoder = new TextDecoder('utf-8');
    const rawStr = textDecoder.decode(new Uint8Array(fileBytes));
    // Match text elements from word/document.xml if plain string, or clean extracted text
    const cleanText = rawStr.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();
    pages = [{ pageNumber: 1, text: cleanText || 'DOCX document text' }];
  } else {
    // TXT or Markdown
    const text = new TextDecoder('utf-8').decode(fileBytes);
    pages = [{ pageNumber: 1, text }];
  }

  const chunks = chunkTextPages(pages, docId);

  return {
    docId,
    fileName,
    fileType: contentType,
    size: fileBytes.byteLength,
    pageCount,
    chunks,
    rawBytes: fileBytes,
  };
}

export async function processWebsiteUrl(urlStr: string): Promise<IngestedDocumentResult> {
  const parsedUrl = new URL(urlStr);
  const resp = await fetch(urlStr, {
    headers: {
      'User-Agent': 'Mozilla/5.0 (compatible; AskDocBot/1.0; +https://askdoc.ai)',
      'Accept': 'text/html,application/xhtml+xml,text/plain',
    },
  });

  if (!resp.ok) {
    throw new Error(`Failed to fetch URL ${urlStr}: HTTP ${resp.status}`);
  }

  const html = await resp.text();
  // Strip head, script, style, navigation
  const bodyText = html
    .replace(/<script\b[^<]*(?:(?!<\/script>)<[^<]*)*<\/script>/gi, ' ')
    .replace(/<style\b[^<]*(?:(?!<\/style>)<[^<]*)*<\/style>/gi, ' ')
    .replace(/<nav\b[^<]*(?:(?!<\/nav>)<[^<]*)*<\/nav>/gi, ' ')
    .replace(/<header\b[^<]*(?:(?!<\/header>)<[^<]*)*<\/header>/gi, ' ')
    .replace(/<footer\b[^<]*(?:(?!<\/footer>)<[^<]*)*<\/footer>/gi, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/\s{2,}/g, '\n\n')
    .trim();

  const docId = `doc-web-${Date.now().toString(36)}`;
  const fileName = `${parsedUrl.hostname}${parsedUrl.pathname.replace(/\/$/, '') || '/page'}`;
  const pages = [{ pageNumber: 1, text: bodyText }];
  const chunks = chunkTextPages(pages, docId);

  return {
    docId,
    fileName: `Web: ${fileName}`,
    fileType: 'text/html',
    size: html.length,
    pageCount: 1,
    chunks,
    rawBytes: new TextEncoder().encode(html).buffer,
  };
}

export async function processGitHubRepo(repoUrl: string): Promise<IngestedDocumentResult> {
  // Example URL: https://github.com/owner/repo
  const match = repoUrl.match(/github\.com\/([^\/]+)\/([^\/]+)/);
  if (!match) {
    throw new Error('Invalid GitHub repository URL. Expected format: https://github.com/owner/repo');
  }

  const owner = match[1];
  const repo = match[2].replace(/\.git$/, '');

  // Fetch README from GitHub raw content
  const readmeUrls = [
    `https://raw.githubusercontent.com/${owner}/${repo}/main/README.md`,
    `https://raw.githubusercontent.com/${owner}/${repo}/master/README.md`,
  ];

  let readmeText = '';
  for (const rUrl of readmeUrls) {
    try {
      const resp = await fetch(rUrl);
      if (resp.ok) {
        readmeText = await resp.text();
        break;
      }
    } catch {
      // try next
    }
  }

  if (!readmeText) {
    readmeText = `# Repository: ${owner}/${repo}\nIndexed via AskDoc GitHub Ingestion Pipeline.`;
  }

  const docId = `doc-gh-${Date.now().toString(36)}`;
  const fileName = `GitHub: ${owner}/${repo}`;
  const pages = [{ pageNumber: 1, text: readmeText }];
  const chunks = chunkTextPages(pages, docId);

  return {
    docId,
    fileName,
    fileType: 'text/markdown',
    size: readmeText.length,
    pageCount: 1,
    chunks,
    rawBytes: new TextEncoder().encode(readmeText).buffer,
  };
}
