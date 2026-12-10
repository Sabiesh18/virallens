import type { DocumentBrief } from '@virallens/shared';
import type { DocumentChunkInput, ParsedDocument } from './types.js';

export function buildDocumentBrief(
  filename: string,
  parsed: ParsedDocument,
  chunks: DocumentChunkInput[],
): DocumentBrief {
  const headings = parsed.headings.slice(0, 12);

  // Extract a concise overview from first non-table prose chunk or first chunk
  const firstProse = chunks.find((c) => !c.isTable && c.content.length > 40);
  const firstTable = chunks.find((c) => c.isTable);

  let snippet = '';
  if (firstProse) {
    const sentences = firstProse.content.replace(/\s+/g, ' ').split(/(?<=[.!?])\s+/);
    snippet = sentences.slice(0, 2).join(' ').slice(0, 280);
  } else if (firstTable) {
    const headerRow = firstTable.content.split('\n')[0] ?? '';
    snippet = `Tabular dataset with columns: ${headerRow.replace(/\|/g, ' ').trim()}`;
  }

  const structureSummary = [
    `${parsed.pageCount} page${parsed.pageCount === 1 ? '' : 's'}`,
    `${parsed.wordCount.toLocaleString()} words`,
    parsed.tableCount > 0 ? `${parsed.tableCount} structured table${parsed.tableCount === 1 ? '' : 's'}` : 'no tables detected',
  ].join(' · ');

  const overview = snippet
    ? `${filename} (${structureSummary}). ${snippet}`
    : `${filename} (${structureSummary}).`;

  const suggestedQuestions: string[] = [];

  if (headings.length > 0) {
    suggestedQuestions.push(`Summarize the key terms in "${headings[0]}".`);
  }
  if (firstTable) {
    const cols = firstTable.content
      .split('\n')[0]
      ?.split('|')
      .map((s) => s.trim())
      .filter(Boolean)
      .slice(0, 4);
    if (cols && cols.length > 0) {
      suggestedQuestions.push(`What values are listed in the table covering ${cols.join(', ')}?`);
    } else {
      suggestedQuestions.push('Summarize the key figures in the document tables.');
    }
  }
  if (headings.length > 1) {
    suggestedQuestions.push(`What does the "${headings[1]}" section state?`);
  }
  if (suggestedQuestions.length < 3) {
    suggestedQuestions.push(`What are the main obligations, rules, or metrics in ${filename}?`);
  }

  return {
    overview,
    headings,
    tableCount: parsed.tableCount,
    pageCount: parsed.pageCount,
    wordCount: parsed.wordCount,
    suggestedQuestions: suggestedQuestions.slice(0, 4),
  };
}
