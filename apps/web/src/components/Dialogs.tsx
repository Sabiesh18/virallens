'use client';

import React, { useEffect, useRef } from 'react';
import { CheckCircle2, FileText, History, Sparkles, Trash2, Upload, X } from 'lucide-react';
import type { DocumentFamilyGroup } from '@virallens/shared';

interface DeleteConfirmDialogProps {
  target: { type: 'family'; family: DocumentFamilyGroup } | { type: 'version'; documentId: string; label: string } | null;
  busy: boolean;
  onCancel: () => void;
  onConfirm: () => void;
}

function useLightDismissFallback(
  dialogRef: React.RefObject<HTMLDialogElement | null>,
  onClose: () => void,
) {
  useEffect(() => {
    const dlg = dialogRef.current;
    if (!dlg || 'closedBy' in HTMLDialogElement.prototype) return;

    const outside = (e: PointerEvent) => {
      const r = dlg.getBoundingClientRect();
      return e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom;
    };

    let pressedOutside = false;
    const onDown = (e: PointerEvent) => {
      pressedOutside = outside(e);
    };
    const onUp = (e: PointerEvent) => {
      if (pressedOutside && outside(e)) {
        dlg.close();
        onClose();
      }
      pressedOutside = false;
    };

    dlg.addEventListener('pointerdown', onDown);
    dlg.addEventListener('pointerup', onUp);
    return () => {
      dlg.removeEventListener('pointerdown', onDown);
      dlg.removeEventListener('pointerup', onUp);
    };
  }, [dialogRef, onClose]);
}

export function DeleteConfirmDialog({ target, busy, onCancel, onConfirm }: DeleteConfirmDialogProps) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  useLightDismissFallback(dialogRef, onCancel);

  useEffect(() => {
    const dlg = dialogRef.current;
    if (!dlg) return;
    if (target && !dlg.open) {
      dlg.showModal();
    } else if (!target && dlg.open) {
      dlg.close();
    }
  }, [target]);

  useEffect(() => {
    const dlg = dialogRef.current;
    if (!dlg) return;
    const handleClose = () => {
      dlg.returnValue = '';
      if (target) onCancel();
    };
    dlg.addEventListener('close', handleClose);
    return () => dlg.removeEventListener('close', handleClose);
  }, [target, onCancel]);

  const titleText =
    target?.type === 'family'
      ? `Permanently delete "${target.family.title}"?`
      : target?.type === 'version'
        ? `Permanently delete ${target.label}?`
        : 'Confirm deletion';

  return (
    <dialog
      ref={dialogRef}
      aria-labelledby="delete-dialog-title"
      closedby="any"
      className="m-auto w-full max-w-md rounded-2xl border border-slate-700 bg-slate-900 p-6 text-slate-100 shadow-2xl"
    >
      <h1 id="delete-dialog-title" className="text-lg font-semibold text-slate-50">
        {titleText}
      </h1>
      <p className="mt-2 text-sm leading-relaxed text-slate-300">
        This performs an immediate hard delete: the uploaded file on disk, all text chunks, vector embeddings, FTS5
        index entries, and saved citation excerpts will be permanently erased.
      </p>
      <div className="mt-6 flex justify-end gap-3">
        <button
          type="button"
          autoFocus
          onClick={onCancel}
          className="rounded-xl border border-slate-700 bg-slate-800 px-4 py-2 text-sm font-medium text-slate-200 hover:bg-slate-700"
        >
          Cancel
        </button>
        <button
          type="button"
          disabled={busy}
          onClick={onConfirm}
          className="inline-flex items-center gap-1.5 rounded-xl bg-rose-600 px-4 py-2 text-sm font-semibold text-white hover:bg-rose-500 disabled:opacity-60"
        >
          <Trash2 className="h-4 w-4" aria-hidden="true" />
          {busy ? 'Deleting...' : 'Delete permanently'}
        </button>
      </div>
    </dialog>
  );
}

interface DocumentBriefDialogProps {
  family: DocumentFamilyGroup | null;
  onClose: () => void;
  onAskQuestion: (question: string, familyId: string) => void;
  onUploadNewVersion: (familyId: string) => void;
  onActivateVersion: (documentId: string) => void;
  onRequestDeleteVersion: (documentId: string, label: string) => void;
}

export function DocumentBriefDialog({
  family,
  onClose,
  onAskQuestion,
  onUploadNewVersion,
  onActivateVersion,
  onRequestDeleteVersion,
}: DocumentBriefDialogProps) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  useLightDismissFallback(dialogRef, onClose);

  useEffect(() => {
    const dlg = dialogRef.current;
    if (!dlg) return;
    if (family && !dlg.open) {
      dlg.showModal();
    } else if (!family && dlg.open) {
      dlg.close();
    }
  }, [family]);

  useEffect(() => {
    const dlg = dialogRef.current;
    if (!dlg) return;
    const handleClose = () => {
      dlg.returnValue = '';
      if (family) onClose();
    };
    dlg.addEventListener('close', handleClose);
    return () => dlg.removeEventListener('close', handleClose);
  }, [family, onClose]);

  const active = family?.activeVersion;

  return (
    <dialog
      ref={dialogRef}
      aria-labelledby="brief-dialog-title"
      closedby="any"
      className="m-auto w-full max-w-2xl rounded-2xl border border-slate-700 bg-slate-900 p-0 text-slate-100 shadow-2xl"
    >
      {family && active && (
        <div className="max-h-[85vh] overflow-y-auto p-6">
          <div className="flex items-start justify-between gap-4 border-b border-slate-800 pb-4">
            <div>
              <div className="flex items-center gap-2">
                <FileText className="h-5 w-5 text-sky-400" aria-hidden="true" />
                <h1 id="brief-dialog-title" className="text-lg font-semibold text-slate-50">
                  {family.title}
                </h1>
                <span className="rounded-full bg-emerald-500/20 px-2 py-0.5 text-xs font-semibold text-emerald-300">
                  v{active.version} Active
                </span>
              </div>
              <p className="mt-1 text-xs text-slate-400">
                {active.filename} · {active.pageCount} pages · {active.tableCount} tables · {active.chunkCount} chunks
              </p>
            </div>
            <button
              type="button"
              onClick={onClose}
              aria-label="Close document details"
              className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-800 hover:text-slate-100"
            >
              <X className="h-5 w-5" aria-hidden="true" />
            </button>
          </div>

          <div className="mt-5 space-y-5">
            <section>
              <h2 className="text-xs font-semibold uppercase tracking-wider text-slate-400">
                Document Brief (For Unfamiliar Files)
              </h2>
              <p className="mt-2 rounded-xl border border-slate-800 bg-slate-950/70 p-3.5 text-sm leading-relaxed text-slate-200">
                {active.brief.overview}
              </p>
            </section>

            {active.brief.headings.length > 0 && (
              <section>
                <h2 className="text-xs font-semibold uppercase tracking-wider text-slate-400">Detected Sections</h2>
                <div className="mt-2 flex flex-wrap gap-1.5">
                  {active.brief.headings.map((h, i) => (
                    <span
                      key={i}
                      className="rounded-lg border border-slate-800 bg-slate-950 px-2.5 py-1 text-xs text-slate-300"
                    >
                      {h}
                    </span>
                  ))}
                </div>
              </section>
            )}

            <section>
              <h2 className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-slate-400">
                <Sparkles className="h-3.5 w-3.5 text-sky-400" aria-hidden="true" />
                Suggested Starter Questions
              </h2>
              <div className="mt-2 grid gap-2">
                {active.brief.suggestedQuestions.map((q, idx) => (
                  <button
                    key={idx}
                    type="button"
                    onClick={() => {
                      onAskQuestion(q, family.familyId);
                      onClose();
                    }}
                    className="rounded-xl border border-slate-800 bg-slate-950/70 px-3.5 py-2.5 text-left text-sm text-sky-200 transition hover:border-sky-500/40 hover:bg-sky-500/10"
                  >
                    {q}
                  </button>
                ))}
              </div>
            </section>

            <section className="border-t border-slate-800 pt-4">
              <div className="flex items-center justify-between">
                <h2 className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-slate-400">
                  <History className="h-3.5 w-3.5 text-slate-400" aria-hidden="true" />
                  Version History ({family.versions.length})
                </h2>
                <button
                  type="button"
                  onClick={() => onUploadNewVersion(family.familyId)}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-sky-500/20 px-3 py-1.5 text-xs font-semibold text-sky-300 hover:bg-sky-500/30"
                >
                  <Upload className="h-3.5 w-3.5" aria-hidden="true" />
                  Upload Newer Version
                </button>
              </div>
              <ul className="mt-3 space-y-2">
                {family.versions.map((ver) => (
                  <li
                    key={ver.id}
                    className={`flex items-center justify-between gap-3 rounded-xl border px-3.5 py-2.5 text-xs ${
                      ver.isActive
                        ? 'border-emerald-500/30 bg-emerald-500/10'
                        : 'border-slate-800 bg-slate-950/50 text-slate-400'
                    }`}
                  >
                    <div className="min-w-0">
                      <div className="flex items-center gap-2 font-medium text-slate-200">
                        <span>v{ver.version}</span>
                        <span className="truncate text-slate-300">{ver.filename}</span>
                        {ver.isActive ? (
                          <span className="inline-flex items-center gap-1 rounded bg-emerald-500/20 px-1.5 py-0.5 text-[11px] font-semibold text-emerald-300">
                            <CheckCircle2 className="h-3 w-3" aria-hidden="true" />
                            Active in RAG
                          </span>
                        ) : (
                          <span className="rounded bg-slate-800 px-1.5 py-0.5 text-[11px] text-slate-400">
                            Superseded (excluded)
                          </span>
                        )}
                      </div>
                      <p className="mt-0.5 text-[11px] text-slate-400">
                        {new Date(ver.createdAt).toLocaleString()} · {ver.tableCount} tables · {ver.chunkCount} chunks
                      </p>
                    </div>
                    <div className="flex shrink-0 items-center gap-2">
                      {!ver.isActive && (
                        <button
                          type="button"
                          onClick={() => onActivateVersion(ver.id)}
                          className="rounded-lg border border-slate-700 px-2.5 py-1 text-xs font-medium text-slate-200 hover:bg-slate-800"
                        >
                          Make active
                        </button>
                      )}
                      <button
                        type="button"
                        aria-label={`Delete version ${ver.version} of ${family.title}`}
                        onClick={() => onRequestDeleteVersion(ver.id, `${family.title} (v${ver.version})`)}
                        className="rounded-lg p-1.5 text-slate-400 hover:bg-rose-500/20 hover:text-rose-300"
                      >
                        <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                      </button>
                    </div>
                  </li>
                ))}
              </ul>
            </section>
          </div>
        </div>
      )}
    </dialog>
  );
}
