import React, { useMemo } from 'react';
import { marked } from 'marked';
import DOMPurify from 'dompurify';

interface MarkdownRendererProps {
  content: string;
  className?: string;
}

// Configure marked with Github Flavored Markdown & line breaks
marked.setOptions({
  gfm: true,
  breaks: true,
});

export const MarkdownRenderer: React.FC<MarkdownRendererProps> = ({ content, className = '' }) => {
  const sanitizedHtml = useMemo(() => {
    if (!content) return '';

    try {
      // 1. Pre-process content if needed to ensure bold headers and standalone titles are cleanly spaced
      const normalizedContent = content
        // Clean multiple redundant blank lines
        .replace(/\n{4,}/g, '\n\n\n');

      // 2. Parse Markdown to HTML
      const rawHtml = marked.parse(normalizedContent) as string;

      // 3. Wrap <table> elements in responsive scroll container
      const withResponsiveTables = rawHtml.replace(
        /<table(\b[^>]*)>/g,
        '<div class="table-container"><table$1>'
      ).replace(/<\/table>/g, '</table></div>');

      // 4. Sanitize via DOMPurify
      return DOMPurify.sanitize(withResponsiveTables, {
        USE_PROFILES: { html: true },
        ADD_ATTR: ['target', 'class'],
      });
    } catch (err) {
      console.warn('Markdown parsing error:', err);
      return DOMPurify.sanitize(content);
    }
  }, [content]);

  if (!content) return null;

  return (
    <div
      className={`askdoc-markdown ${className}`}
      dangerouslySetInnerHTML={{ __html: sanitizedHtml }}
    />
  );
};
