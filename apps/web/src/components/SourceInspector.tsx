'use client';

import React, { useState } from 'react';
import { BookOpenCheck, FileText, Hash, Layers, Table2 } from 'lucide-react';
import type { Citation } from '@virallens/shared';
import { MarkdownRenderer } from './MarkdownRenderer';

interface SourceInspectorProps {
  citation: Citation | null;
  availableCitations: Citation[];
  onSelectCitation: (citation: Citation) => void;
}

export function SourceInspector({
  citation,
  availableCitations,
  onSelectCitation,
}: SourceInspectorProps) {
  const [showRaw, setShowRaw] = useState(false);

  return (
    <aside
      aria-label="Source citation inspector"
      className="flex h-full flex-col border-l border-slate-800/90 bg-slate-950/60"
    >
      <div className="flex items-center justify-between border-b border-slate-800 px-4 py-3">
        <div className="flex items-center gap-2">
          <BookOpenCheck className="h-4 w-4 text-sky-400" aria-hidden="true" />
          <h2 className="text-sm font-semibold text-slate-100">Source Inspector</h2>
        </div>
        {citation && (
          <button
            type="button"
            onClick={() => setShowRaw((r) => !r)}
            className="rounded-lg border border-slate-700 px-2 py-1 text-[11px] font-medium text-slate-300 hover:bg-slate-800"
          >
            {showRaw ? 'Formatted' : 'Raw text'}
          </button>
        )}
      </div>

      {!citation ? (
        <div className="flex flex-1 flex-col items-center justify-center p-6 text-center">
          <BookOpenCheck className="mb-3 h-8 w-8 text-slate-600" aria-hidden="true" />
          <p className="text-sm font-medium text-slate-300">Verify every claim</p>
          <p className="mt-1 text-xs leading-relaxed text-slate-500">
            Click any citation badge like <span className="rounded bg-sky-500/20 px-1 text-sky-300">[1]</span> in an
            answer to inspect the exact document version, page number, and extracted text or table.
          </p>
        </div>
      ) : (
        <div className="flex-1 overflow-y-auto p-4 space-y-4">
          {availableCitations.length > 1 && (
            <div className="flex flex-wrap gap-1.5" role="group" aria-label="Switch citation source">
              {availableCitations.map((c) => {
                const active = c.chunkId === citation.chunkId && c.index === citation.index;
                return (
                  <button
                    key={`${c.chunkId}:${c.index}`}
                    type="button"
                    onClick={() => onSelectCitation(c)}
                    className={`rounded-lg px-2.5 py-1 text-xs font-semibold transition ${
                      active
                        ? 'bg-sky-500 text-slate-950'
                        : 'border border-slate-800 bg-slate-900 text-slate-300 hover:bg-slate-800'
                    }`}
                  >
                    [{c.index}] {c.documentTitle}
                  </button>
                );
              })}
            </div>
          )}

          <div className="rounded-xl border border-slate-800 bg-slate-900/90 p-3.5 space-y-2.5">
            <div className="flex items-start justify-between gap-2">
              <div className="flex items-center gap-2 min-w-0">
                <FileText className="h-4 w-4 shrink-0 text-sky-400" aria-hidden="true" />
                <span className="truncate text-sm font-semibold text-slate-100">{citation.documentTitle}</span>
              </div>
              <span className="shrink-0 rounded-full bg-emerald-500/15 px-2 py-0.5 text-[11px] font-semibold text-emerald-300">
                v{citation.version}
              </span>
            </div>

            <dl className="grid grid-cols-2 gap-2 text-xs text-slate-400">
              <div className="flex items-center gap-1.5">
                <Hash className="h-3.5 w-3.5 text-slate-500" aria-hidden="true" />
                <dt className="sr-only">Page</dt>
                <dd>Page {citation.pageNumber}</dd>
              </div>
              <div className="flex items-center gap-1.5">
                <Layers className="h-3.5 w-3.5 text-slate-500" aria-hidden="true" />
                <dt className="sr-only">Match score</dt>
                <dd>Score {(citation.score * 100).toFixed(0)}%</dd>
              </div>
            </dl>

            {citation.sectionHeading && (
              <div className="rounded-lg bg-slate-950/70 px-2.5 py-1.5 text-xs text-slate-300">
                <span className="text-slate-500">Section: </span>
                <span className="font-medium text-slate-200">{citation.sectionHeading}</span>
              </div>
            )}

            {citation.isTable && (
              <div className="inline-flex items-center gap-1.5 rounded-md bg-amber-500/15 px-2 py-1 text-[11px] font-medium text-amber-300">
                <Table2 className="h-3.5 w-3.5" aria-hidden="true" />
                Structured Table Chunk
              </div>
            )}
          </div>

          <div className="rounded-xl border border-slate-800 bg-slate-900/70 p-3.5">
            <h3 className="mb-2 text-xs font-semibold uppercase tracking-wider text-slate-400">
              Verbatim Extracted Source [{citation.index}]
            </h3>
            {showRaw ? (
              <pre
                tabIndex={0}
                className="max-h-[55vh] overflow-auto whitespace-pre-wrap break-words font-mono text-xs leading-relaxed text-slate-300"
              >
                {citation.fullText}
              </pre>
            ) : (
              <div className="text-sm leading-relaxed text-slate-200">
                <MarkdownRenderer content={citation.fullText} />
              </div>
            )}
          </div>
        </div>
      )}
    </aside>
  );
}
