'use client';

import React from 'react';
import type { Citation } from '@virallens/shared';

interface MarkdownRendererProps {
  content: string;
  citations?: Citation[];
  activeCitationKey?: string | null;
  onSelectCitation?: (citation: Citation) => void;
}

function renderInlineWithCitations(
  text: string,
  citations: Citation[],
  activeCitationKey: string | null | undefined,
  onSelectCitation?: (citation: Citation) => void,
): React.ReactNode[] {
  const tokens = text.split(/(\[\d+\]|\*\*[^*]+\*\*|`[^`]+`)/g);
  return tokens.map((tok, i) => {
    if (!tok) return null;

    const citeMatch = /^\[(\d+)\]$/.exec(tok);
    if (citeMatch) {
      const idx = Number(citeMatch[1]);
      const found = citations.find((c) => c.index === idx);
      if (!found) {
        return (
          <span key={i} className="text-xs text-slate-400">
            {tok}
          </span>
        );
      }
      const key = `${found.chunkId}:${found.index}`;
      const isSelected = activeCitationKey === key;
      return (
        <button
          key={i}
          type="button"
          onClick={() => onSelectCitation?.(found)}
          aria-label={`Inspect citation ${idx}: ${found.filename} page ${found.pageNumber}`}
          className={`mx-0.5 inline-flex items-center rounded px-1.5 py-0.5 text-xs font-semibold transition focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-sky-400 ${
            isSelected
              ? 'bg-sky-400 text-slate-950'
              : 'bg-sky-500/20 text-sky-300 hover:bg-sky-500/35'
          }`}
        >
          [{idx}]
        </button>
      );
    }

    if (tok.startsWith('**') && tok.endsWith('**')) {
      return (
        <strong key={i} className="font-semibold text-slate-100">
          {tok.slice(2, -2)}
        </strong>
      );
    }

    if (tok.startsWith('`') && tok.endsWith('`')) {
      return (
        <code key={i} className="rounded bg-slate-800 px-1 py-0.5 font-mono text-xs text-sky-200">
          {tok.slice(1, -1)}
        </code>
      );
    }

    return <React.Fragment key={i}>{tok}</React.Fragment>;
  });
}

function parseTableRows(blockLines: string[]): { headers: string[]; rows: string[][] } | null {
  if (blockLines.length < 2) return null;
  const splitRow = (line: string) =>
    line
      .trim()
      .replace(/^\|/, '')
      .replace(/\|$/, '')
      .split('|')
      .map((cell) => cell.trim());

  const headers = splitRow(blockLines[0]!);
  const sep = blockLines[1]!.trim();
  const isSep = /^\|?[\s:|-]+\|?$/.test(sep);
  const dataLines = isSep ? blockLines.slice(2) : blockLines.slice(1);
  return {
    headers,
    rows: dataLines.map(splitRow),
  };
}

export function MarkdownRenderer({
  content,
  citations = [],
  activeCitationKey,
  onSelectCitation,
}: MarkdownRendererProps) {
  const lines = content.replace(/\r\n/g, '\n').split('\n');
  const blocks: React.ReactNode[] = [];
  let i = 0;

  while (i < lines.length) {
    const line = lines[i] ?? '';
    const trimmed = line.trim();

    if (!trimmed) {
      i++;
      continue;
    }

    // Markdown table block
    if (trimmed.startsWith('|') && i + 1 < lines.length && lines[i + 1]!.trim().startsWith('|')) {
      const tableLines: string[] = [];
      while (i < lines.length && lines[i]!.trim().startsWith('|')) {
        tableLines.push(lines[i]!.trim());
        i++;
      }
      const parsed = parseTableRows(tableLines);
      if (parsed) {
        blocks.push(
          <div key={`tbl-${i}`} className="my-2 overflow-x-auto rounded-lg border border-slate-700/70 bg-slate-950/60">
            <table className="w-full border-collapse text-left text-xs">
              <thead className="bg-slate-800/80 text-slate-200">
                <tr>
                  {parsed.headers.map((h, hi) => (
                    <th key={hi} scope="col" className="border-b border-slate-700 px-3 py-2 font-semibold">
                      {renderInlineWithCitations(h, citations, activeCitationKey, onSelectCitation)}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {parsed.rows.map((r, ri) => (
                  <tr key={ri} className="border-b border-slate-800/70 last:border-0 hover:bg-slate-800/30">
                    {parsed.headers.map((_, ci) => (
                      <td key={ci} className="px-3 py-1.5 text-slate-300 align-top">
                        {renderInlineWithCitations(r[ci] ?? '', citations, activeCitationKey, onSelectCitation)}
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>,
        );
        continue;
      }
    }

    // Bullet list block
    if (/^[-*]\s+/.test(trimmed)) {
      const items: string[] = [];
      while (i < lines.length && /^[-*]\s+/.test(lines[i]!.trim())) {
        items.push(lines[i]!.trim().replace(/^[-*]\s+/, ''));
        i++;
      }
      blocks.push(
        <ul key={`ul-${i}`} className="my-1.5 list-disc space-y-1.5 pl-5 text-sm leading-relaxed text-slate-200">
          {items.map((item, idx) => (
            <li key={idx}>{renderInlineWithCitations(item, citations, activeCitationKey, onSelectCitation)}</li>
          ))}
        </ul>,
      );
      continue;
    }

    // Paragraph
    const paraLines: string[] = [trimmed];
    i++;
    while (
      i < lines.length &&
      lines[i]!.trim() !== '' &&
      !lines[i]!.trim().startsWith('|') &&
      !/^[-*]\s+/.test(lines[i]!.trim())
    ) {
      paraLines.push(lines[i]!.trim());
      i++;
    }
    blocks.push(
      <p key={`p-${i}`} className="my-1.5 text-sm leading-relaxed text-slate-200">
        {renderInlineWithCitations(paraLines.join(' '), citations, activeCitationKey, onSelectCitation)}
      </p>,
    );
  }

  return <div className="space-y-1">{blocks}</div>;
}
