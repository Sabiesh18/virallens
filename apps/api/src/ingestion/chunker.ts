import type { DocumentChunkInput, ParsedBlock } from './types.js';

const MAX_PROSE_CHARS = 1100;
const PROSE_OVERLAP_CHARS = 150;
const MAX_TABLE_CHARS = 1800;

function splitTableIntoChunks(
  tableText: string,
  pageNumber: number,
  sectionHeading: string | null,
  startIndex: number,
): DocumentChunkInput[] {
  const lines = tableText.split('\n').filter((l) => l.trim().length > 0);
  if (lines.length <= 2 || tableText.length <= MAX_TABLE_CHARS) {
    return [
      {
        chunkIndex: startIndex,
        pageNumber,
        sectionHeading,
        isTable: true,
        content: tableText,
      },
    ];
  }

  const headerLine = lines[0]!;
  const sepLine = lines[1]!;
  const isMarkdownHeader = /^\|[\s:|-]+\|$/.test(sepLine.trim());
  const headerPrefix = isMarkdownHeader ? `${headerLine}\n${sepLine}` : headerLine;
  const bodyLines = isMarkdownHeader ? lines.slice(2) : lines.slice(1);

  const chunks: DocumentChunkInput[] = [];
  let currentRows: string[] = [];
  let currentLen = headerPrefix.length;

  for (const row of bodyLines) {
    if (currentRows.length > 0 && currentLen + row.length + 1 > MAX_TABLE_CHARS) {
      chunks.push({
        chunkIndex: startIndex + chunks.length,
        pageNumber,
        sectionHeading,
        isTable: true,
        content: `${headerPrefix}\n${currentRows.join('\n')}`,
      });
      currentRows = [];
      currentLen = headerPrefix.length;
    }
    currentRows.push(row);
    currentLen += row.length + 1;
  }

  if (currentRows.length > 0) {
    chunks.push({
      chunkIndex: startIndex + chunks.length,
      pageNumber,
      sectionHeading,
      isTable: true,
      content: `${headerPrefix}\n${currentRows.join('\n')}`,
    });
  }

  return chunks;
}

function splitProseSentences(text: string): string[] {
  const parts = text.match(/[^.!?]+[.!?]+(\s+|$)|[^.!?]+$/g);
  return (parts ?? [text]).map((s) => s.trim()).filter(Boolean);
}

export function chunkParsedBlocks(blocks: ParsedBlock[]): DocumentChunkInput[] {
  const chunks: DocumentChunkInput[] = [];
  let proseBuf = '';
  let prosePage = 1;
  let proseHeading: string | null = null;

  const flushProse = () => {
    const trimmed = proseBuf.trim();
    if (!trimmed) {
      proseBuf = '';
      return;
    }

    if (trimmed.length <= MAX_PROSE_CHARS) {
      chunks.push({
        chunkIndex: chunks.length,
        pageNumber: prosePage,
        sectionHeading: proseHeading,
        isTable: false,
        content: trimmed,
      });
      proseBuf = '';
      return;
    }

    const sentences = splitProseSentences(trimmed);
    let current = '';
    for (const sentence of sentences) {
      if (current.length > 0 && current.length + sentence.length + 1 > MAX_PROSE_CHARS) {
        chunks.push({
          chunkIndex: chunks.length,
          pageNumber: prosePage,
          sectionHeading: proseHeading,
          isTable: false,
          content: current.trim(),
        });
        const tail = current.slice(-PROSE_OVERLAP_CHARS).trim();
        current = tail ? `${tail} ${sentence}` : sentence;
      } else {
        current = current ? `${current} ${sentence}` : sentence;
      }
    }

    if (current.trim()) {
      chunks.push({
        chunkIndex: chunks.length,
        pageNumber: prosePage,
        sectionHeading: proseHeading,
        isTable: false,
        content: current.trim(),
      });
    }
    proseBuf = '';
  };

  for (const block of blocks) {
    if (block.type === 'heading') {
      flushProse();
      proseHeading = block.sectionHeading ?? block.text;
      prosePage = block.pageNumber;
      proseBuf = `${block.text}\n`;
      continue;
    }

    if (block.type === 'table') {
      flushProse();
      const tableChunks = splitTableIntoChunks(
        block.text,
        block.pageNumber,
        block.sectionHeading,
        chunks.length,
      );
      chunks.push(...tableChunks);
      continue;
    }

    // Paragraph block
    if (proseBuf && (block.sectionHeading !== proseHeading || proseBuf.length + block.text.length > MAX_PROSE_CHARS * 1.4)) {
      flushProse();
    }
    if (!proseBuf) {
      prosePage = block.pageNumber;
      proseHeading = block.sectionHeading;
    }
    proseBuf += (proseBuf ? '\n' : '') + block.text;
  }

  flushProse();
  return chunks;
}
