import mammoth from 'mammoth';
import type { ParsedBlock, ParsedDocument } from './types.js';

function stripHtmlTags(html: string): string {
  return html
    .replace(/<br\s*\/?>/gi, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&nbsp;/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function htmlTableToMarkdown(tableHtml: string): string | null {
  const rowMatches = [...tableHtml.matchAll(/<tr\b[^>]*>([\s\S]*?)<\/tr>/gi)];
  const rows: string[][] = [];

  for (const rowMatch of rowMatches) {
    const cellMatches = [...(rowMatch[1] ?? '').matchAll(/<(th|td)\b[^>]*>([\s\S]*?)<\/\1>/gi)];
    const cells = cellMatches.map((c) => stripHtmlTags(c[2] ?? '').replace(/\|/g, '\\|'));
    if (cells.length > 0) rows.push(cells);
  }

  if (rows.length === 0) return null;
  const colCount = Math.max(...rows.map((r) => r.length));
  const padded = rows.map((r) => {
    const copy = [...r];
    while (copy.length < colCount) copy.push('');
    return copy;
  });

  const header = padded[0]!;
  const sep = header.map(() => '---');
  const formatRow = (r: string[]) => `| ${r.join(' | ')} |`;
  return [formatRow(header), formatRow(sep), ...padded.slice(1).map(formatRow)].join('\n');
}

export async function parseDocxBuffer(buffer: Buffer): Promise<ParsedDocument> {
  const result = await mammoth.convertToHtml({ buffer });
  const html = result.value || '';

  const blocks: ParsedBlock[] = [];
  const headings: string[] = [];
  let currentHeading: string | null = null;
  let tableCount = 0;

  const tokenRegex = /(<h[1-6]\b[^>]*>[\s\S]*?<\/h[1-6]>|<table\b[^>]*>[\s\S]*?<\/table>|<p\b[^>]*>[\s\S]*?<\/p>|<li\b[^>]*>[\s\S]*?<\/li>)/gi;
  let match: RegExpExecArray | null;

  while ((match = tokenRegex.exec(html)) !== null) {
    const chunk = match[0];
    if (/^<h[1-6]/i.test(chunk)) {
      const text = stripHtmlTags(chunk);
      if (text) {
        currentHeading = text;
        headings.push(text);
        blocks.push({ type: 'heading', pageNumber: 1, sectionHeading: currentHeading, text });
      }
    } else if (/^<table/i.test(chunk)) {
      const md = htmlTableToMarkdown(chunk);
      if (md) {
        tableCount++;
        blocks.push({ type: 'table', pageNumber: 1, sectionHeading: currentHeading, text: md });
      }
    } else {
      const text = stripHtmlTags(chunk);
      if (text) {
        blocks.push({ type: 'paragraph', pageNumber: 1, sectionHeading: currentHeading, text });
      }
    }
  }

  if (blocks.length === 0) {
    const raw = await mammoth.extractRawText({ buffer });
    return parsePlainOrMarkdownText(raw.value || '');
  }

  const fullText = blocks.map((b) => b.text).join(' ');
  const wordCount = fullText.trim() ? fullText.trim().split(/\s+/).length : 0;
  return {
    pageCount: Math.max(1, Math.ceil(wordCount / 400)),
    tableCount,
    wordCount,
    headings: [...new Set(headings)],
    blocks,
  };
}

function parseCsvLine(line: string, delimiter: string): string[] {
  const cells: string[] = [];
  let current = '';
  let inQuotes = false;

  for (let i = 0; i < line.length; i++) {
    const ch = line[i]!;
    if (ch === '"') {
      if (inQuotes && line[i + 1] === '"') {
        current += '"';
        i++;
      } else {
        inQuotes = !inQuotes;
      }
    } else if (ch === delimiter && !inQuotes) {
      cells.push(current.trim());
      current = '';
    } else {
      current += ch;
    }
  }
  cells.push(current.trim());
  return cells;
}

export function parseCsvText(raw: string): ParsedDocument {
  const lines = raw
    .replace(/\r\n/g, '\n')
    .split('\n')
    .map((l) => l.trimEnd())
    .filter((l) => l.trim().length > 0);

  if (lines.length === 0) {
    return { pageCount: 1, tableCount: 0, wordCount: 0, headings: [], blocks: [] };
  }

  const sample = lines[0]!;
  const delimiter = sample.split('\t').length > sample.split(',').length ? '\t' : ',';
  const rows = lines.map((l) => parseCsvLine(l, delimiter).map((c) => c.replace(/\|/g, '\\|')));
  const colCount = Math.max(...rows.map((r) => r.length));
  const normalized = rows.map((r) => {
    const copy = [...r];
    while (copy.length < colCount) copy.push('');
    return copy;
  });

  const header = normalized[0]!;
  const sep = header.map(() => '---');
  const formatRow = (r: string[]) => `| ${r.join(' | ')} |`;
  const mdTable = [formatRow(header), formatRow(sep), ...normalized.slice(1).map(formatRow)].join('\n');

  const wordCount = normalized.flat().join(' ').trim().split(/\s+/).filter(Boolean).length;
  return {
    pageCount: 1,
    tableCount: 1,
    wordCount,
    headings: [],
    blocks: [{ type: 'table', pageNumber: 1, sectionHeading: 'Table Data', text: mdTable }],
  };
}

export function parsePlainOrMarkdownText(raw: string): ParsedDocument {
  const lines = raw.replace(/\r\n/g, '\n').split('\n');
  const blocks: ParsedBlock[] = [];
  const headings: string[] = [];
  let currentHeading: string | null = null;
  let tableCount = 0;

  let i = 0;
  let paraLines: string[] = [];

  const flushPara = () => {
    const text = paraLines.join(' ').replace(/\s+/g, ' ').trim();
    if (text) {
      blocks.push({ type: 'paragraph', pageNumber: 1, sectionHeading: currentHeading, text });
    }
    paraLines = [];
  };

  while (i < lines.length) {
    const line = lines[i]!;
    const trimmed = line.trim();

    if (!trimmed) {
      flushPara();
      i++;
      continue;
    }

    // Markdown heading
    const headingMatch = /^#{1,6}\s+(.+)$/.exec(trimmed);
    if (headingMatch) {
      flushPara();
      currentHeading = headingMatch[1]!.trim();
      headings.push(currentHeading);
      blocks.push({ type: 'heading', pageNumber: 1, sectionHeading: currentHeading, text: currentHeading });
      i++;
      continue;
    }

    // Markdown pipe table detection
    if (trimmed.startsWith('|') && i + 1 < lines.length && /^\|?[\s:|-]+\|/.test(lines[i + 1]!.trim())) {
      flushPara();
      const tableLines: string[] = [trimmed];
      let j = i + 1;
      while (j < lines.length && lines[j]!.trim().startsWith('|')) {
        tableLines.push(lines[j]!.trim());
        j++;
      }
      tableCount++;
      blocks.push({
        type: 'table',
        pageNumber: 1,
        sectionHeading: currentHeading,
        text: tableLines.join('\n'),
      });
      i = j;
      continue;
    }

    paraLines.push(trimmed);
    i++;
  }

  flushPara();
  const fullText = blocks.map((b) => b.text).join(' ');
  const wordCount = fullText.trim() ? fullText.trim().split(/\s+/).length : 0;

  return {
    pageCount: Math.max(1, Math.ceil(wordCount / 400)),
    tableCount,
    wordCount,
    headings: [...new Set(headings)],
    blocks,
  };
}
