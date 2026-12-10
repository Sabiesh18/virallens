'use client';

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  CheckSquare,
  Cpu,
  FileText,
  Info,
  LogOut,
  MessageSquarePlus,
  Send,
  ShieldCheck,
  Sparkles,
  Square,
  Table2,
  Trash2,
  Upload,
} from 'lucide-react';
import type {
  ChatMessageDTO,
  ChatSessionDTO,
  Citation,
  DocumentFamilyGroup,
  EngineInfoDTO,
  UserProfile,
} from '@virallens/shared';
import { api } from '@/lib/api';
import { DeleteConfirmDialog, DocumentBriefDialog } from './Dialogs';
import { MarkdownRenderer } from './MarkdownRenderer';
import { SourceInspector } from './SourceInspector';

interface WorkspaceShellProps {
  user: UserProfile;
  engine: EngineInfoDTO | null;
  onLoggedOut: () => void;
}

export function WorkspaceShell({ user, engine, onLoggedOut }: WorkspaceShellProps) {
  const [documents, setDocuments] = useState<DocumentFamilyGroup[]>([]);
  const [selectedFamilyIds, setSelectedFamilyIds] = useState<string[]>([]);
  const [sessions, setSessions] = useState<ChatSessionDTO[]>([]);
  const [activeSessionId, setActiveSessionId] = useState<string | undefined>(undefined);
  const [messages, setMessages] = useState<ChatMessageDTO[]>([]);

  const [question, setQuestion] = useState('');
  const [asking, setAsking] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [uploadTargetFamilyId, setUploadTargetFamilyId] = useState<string | undefined>(undefined);
  const [statusBanner, setStatusBanner] = useState<{ kind: 'info' | 'error'; text: string } | null>(null);

  const [briefFamily, setBriefFamily] = useState<DocumentFamilyGroup | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<
    { type: 'family'; family: DocumentFamilyGroup } | { type: 'version'; documentId: string; label: string } | null
  >(null);
  const [deleting, setDeleting] = useState(false);

  const [selectedCitation, setSelectedCitation] = useState<Citation | null>(null);
  const [latestCitations, setLatestCitations] = useState<Citation[]>([]);

  const fileInputRef = useRef<HTMLInputElement>(null);
  const messagesEndRef = useRef<HTMLDivElement>(null);

  const loadInitialData = useCallback(async () => {
    try {
      const [docsRes, sessRes] = await Promise.all([api.listDocuments(), api.listSessions()]);
      setDocuments(docsRes.documents);
      setSessions(sessRes.sessions);
    } catch (err) {
      setStatusBanner({ kind: 'error', text: err instanceof Error ? err.message : 'Failed to load workspace data' });
    }
  }, []);

  useEffect(() => {
    void loadInitialData();
  }, [loadInitialData]);

  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages, asking]);

  const handleOpenUpload = (familyId?: string) => {
    setUploadTargetFamilyId(familyId);
    if (fileInputRef.current) {
      fileInputRef.current.value = '';
      fileInputRef.current.click();
    }
  };

  const handleFileSelected = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    setUploading(true);
    setStatusBanner(null);
    try {
      const res = await api.uploadDocument(file, uploadTargetFamilyId);
      const updated = res.document;
      setDocuments((prev) => {
        const idx = prev.findIndex((d) => d.familyId === updated.familyId);
        if (idx >= 0) {
          const copy = [...prev];
          copy[idx] = updated;
          return copy;
        }
        return [updated, ...prev];
      });
      if (briefFamily?.familyId === updated.familyId) {
        setBriefFamily(updated);
      }
      setStatusBanner({
        kind: 'info',
        text: `Ingested "${updated.title}" v${updated.activeVersion.version} (${updated.activeVersion.tableCount} tables, ${updated.activeVersion.chunkCount} chunks).`,
      });
    } catch (err) {
      setStatusBanner({ kind: 'error', text: err instanceof Error ? err.message : 'Upload failed' });
    } finally {
      setUploading(false);
      setUploadTargetFamilyId(undefined);
    }
  };

  const handleSelectSession = async (sessionId: string) => {
    setActiveSessionId(sessionId);
    setStatusBanner(null);
    try {
      const res = await api.getSessionMessages(sessionId);
      setMessages(res.messages);
      const lastAssistant = [...res.messages].reverse().find((m) => m.role === 'assistant' && m.citations.length > 0);
      setLatestCitations(lastAssistant?.citations ?? []);
      setSelectedCitation(lastAssistant?.citations[0] ?? null);
    } catch (err) {
      setStatusBanner({ kind: 'error', text: err instanceof Error ? err.message : 'Could not load chat history' });
    }
  };

  const handleNewChat = () => {
    setActiveSessionId(undefined);
    setMessages([]);
    setSelectedCitation(null);
    setLatestCitations([]);
    setStatusBanner(null);
  };

  const submitQuestion = async (rawQuestion: string, overrideFamilyIds?: string[]) => {
    const q = rawQuestion.trim();
    if (!q || asking) return;

    setAsking(true);
    setStatusBanner(null);
    const scopeIds = overrideFamilyIds ?? (selectedFamilyIds.length > 0 ? selectedFamilyIds : undefined);

    const optimisticUserMsg: ChatMessageDTO = {
      id: `temp-${Date.now()}`,
      sessionId: activeSessionId || 'pending',
      role: 'user',
      content: q,
      abstained: false,
      citations: [],
      providerUsed: null,
      createdAt: new Date().toISOString(),
    };
    setMessages((prev) => [...prev, optimisticUserMsg]);
    setQuestion('');

    try {
      const res = await api.ask({
        question: q,
        sessionId: activeSessionId,
        documentFamilyIds: scopeIds,
      });

      setActiveSessionId(res.sessionId);
      setMessages((prev) => [
        ...prev.filter((m) => m.id !== optimisticUserMsg.id),
        res.userMessage,
        res.assistantMessage,
      ]);

      setLatestCitations(res.assistantMessage.citations);
      setSelectedCitation(res.assistantMessage.citations[0] ?? null);

      const sessRes = await api.listSessions();
      setSessions(sessRes.sessions);
    } catch (err) {
      setMessages((prev) => prev.filter((m) => m.id !== optimisticUserMsg.id));
      setQuestion(q);
      setStatusBanner({ kind: 'error', text: err instanceof Error ? err.message : 'Failed to answer question' });
    } finally {
      setAsking(false);
    }
  };

  const handleConfirmDelete = async () => {
    if (!deleteTarget) return;
    setDeleting(true);
    try {
      if (deleteTarget.type === 'family') {
        const fid = deleteTarget.family.familyId;
        await api.deleteFamily(fid);
        setDocuments((prev) => prev.filter((d) => d.familyId !== fid));
        setSelectedFamilyIds((prev) => prev.filter((id) => id !== fid));
        if (briefFamily?.familyId === fid) setBriefFamily(null);
        if (selectedCitation?.familyId === fid) setSelectedCitation(null);
        setStatusBanner({
          kind: 'info',
          text: `Permanently deleted "${deleteTarget.family.title}" and purged all chunks, vectors, and files.`,
        });
      } else {
        await api.deleteVersion(deleteTarget.documentId);
        const docsRes = await api.listDocuments();
        setDocuments(docsRes.documents);
        if (briefFamily) {
          const updated = docsRes.documents.find((d) => d.familyId === briefFamily.familyId) ?? null;
          setBriefFamily(updated);
        }
        if (selectedCitation?.documentId === deleteTarget.documentId) setSelectedCitation(null);
        setStatusBanner({ kind: 'info', text: `Permanently deleted ${deleteTarget.label}.` });
      }
      if (activeSessionId) {
        const msgRes = await api.getSessionMessages(activeSessionId);
        setMessages(msgRes.messages);
      }
    } catch (err) {
      setStatusBanner({ kind: 'error', text: err instanceof Error ? err.message : 'Deletion failed' });
    } finally {
      setDeleting(false);
      setDeleteTarget(null);
    }
  };

  const handleActivateVersion = async (documentId: string) => {
    try {
      const res = await api.activateVersion(documentId);
      setDocuments((prev) => prev.map((d) => (d.familyId === res.document.familyId ? res.document : d)));
      setBriefFamily(res.document);
      setStatusBanner({
        kind: 'info',
        text: `Switched active version of "${res.document.title}" to v${res.document.activeVersion.version}.`,
      });
    } catch (err) {
      setStatusBanner({ kind: 'error', text: err instanceof Error ? err.message : 'Failed to activate version' });
    }
  };

  const handleDeleteSession = async (sessionId: string) => {
    try {
      await api.deleteSession(sessionId);
      setSessions((prev) => prev.filter((s) => s.id !== sessionId));
      if (activeSessionId === sessionId) {
        handleNewChat();
      }
    } catch (err) {
      setStatusBanner({ kind: 'error', text: err instanceof Error ? err.message : 'Failed to delete chat' });
    }
  };

  const toggleFamilyScope = (familyId: string) => {
    setSelectedFamilyIds((prev) =>
      prev.includes(familyId) ? prev.filter((id) => id !== familyId) : [...prev, familyId],
    );
  };

  const suggestedChips = useMemo(() => {
    const targetDocs =
      selectedFamilyIds.length > 0
        ? documents.filter((d) => selectedFamilyIds.includes(d.familyId))
        : documents;
    return targetDocs.flatMap((d) => d.activeVersion.brief.suggestedQuestions).slice(0, 4);
  }, [documents, selectedFamilyIds]);

  const activeCitationKey = selectedCitation ? `${selectedCitation.chunkId}:${selectedCitation.index}` : null;

  return (
    <div className="flex h-screen flex-col overflow-hidden bg-slate-950 text-slate-100">
      <a href="#chat-main" className="skip-link visually-hidden rounded bg-sky-500 px-3 py-2 text-sm font-semibold text-slate-950">
        Skip to chat workspace
      </a>

      <header className="flex shrink-0 items-center justify-between border-b border-slate-800 bg-slate-900/80 px-4 py-2.5 sm:px-6">
        <div className="flex items-center gap-3">
          <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-sky-500/20 text-sky-400">
            <ShieldCheck className="h-5 w-5" aria-hidden="true" />
          </div>
          <div>
            <span className="text-sm font-bold tracking-tight text-slate-50">ViralLens DocChat</span>
            <p className="hidden text-[11px] text-slate-400 sm:block">
              Private · Version-Locked · Table-Preserving RAG
            </p>
          </div>
        </div>

        <div className="flex items-center gap-3">
          {engine && (
            <span
              className="hidden items-center gap-1.5 rounded-full border border-slate-700 bg-slate-800/80 px-3 py-1 text-xs text-slate-300 md:inline-flex"
              title={`Embedding: ${engine.embedModel}`}
            >
              <Cpu className="h-3.5 w-3.5 text-sky-400" aria-hidden="true" />
              {engine.modeLabel}
            </span>
          )}
          <span className="text-xs text-slate-300">
            <span className="sr-only">Signed in as </span>
            {user.name}
          </span>
          <button
            type="button"
            onClick={async () => {
              await api.logout();
              onLoggedOut();
            }}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700 px-2.5 py-1.5 text-xs font-medium text-slate-300 hover:bg-slate-800 hover:text-white"
          >
            <LogOut className="h-3.5 w-3.5" aria-hidden="true" />
            Sign out
          </button>
        </div>
      </header>

      <div className="grid min-h-0 flex-1 grid-cols-1 lg:grid-cols-[310px_minmax(0,1fr)_350px]">
        {/* Left Sidebar: Documents & Chat Sessions */}
        <aside aria-label="Documents and chat history" className="flex min-h-0 flex-col border-r border-slate-800 bg-slate-900/50">
          <div className="border-b border-slate-800 p-3.5 space-y-2.5">
            <input
              ref={fileInputRef}
              type="file"
              accept=".pdf,.docx,.md,.markdown,.txt,.csv,.tsv"
              className="hidden"
              onChange={handleFileSelected}
            />
            <button
              type="button"
              disabled={uploading}
              onClick={() => handleOpenUpload(undefined)}
              className="flex w-full items-center justify-center gap-2 rounded-xl bg-sky-500 px-3.5 py-2.5 text-sm font-semibold text-slate-950 transition hover:bg-sky-400 disabled:opacity-60"
            >
              <Upload className="h-4 w-4" aria-hidden="true" />
              {uploading ? 'Parsing & indexing...' : 'Upload Document'}
            </button>
            <p className="text-[11px] text-slate-400">
              PDF, DOCX, Markdown, TXT, CSV. Uploading the same filename creates a new active version.
            </p>
            {uploading && (
              <div className="space-y-1">
                <label htmlFor="upload-prog" className="sr-only">
                  Document upload progress
                </label>
                <progress id="upload-prog" className="h-1.5 w-full accent-sky-400" />
              </div>
            )}
          </div>

          <div className="flex-1 overflow-y-auto p-3.5 space-y-5">
            <section aria-labelledby="docs-list-heading">
              <div className="mb-2 flex items-center justify-between">
                <h2 id="docs-list-heading" className="text-xs font-semibold uppercase tracking-wider text-slate-400">
                  Your Active Documents ({documents.length})
                </h2>
                {selectedFamilyIds.length > 0 && (
                  <button
                    type="button"
                    onClick={() => setSelectedFamilyIds([])}
                    className="text-[11px] font-medium text-sky-400 hover:underline"
                  >
                    Clear filter
                  </button>
                )}
              </div>

              {documents.length === 0 ? (
                <div className="rounded-xl border border-dashed border-slate-800 p-4 text-center text-xs text-slate-500">
                  No documents yet. Upload a contract, policy, report, or table-heavy PDF to begin.
                </div>
              ) : (
                <ul className="space-y-2">
                  {documents.map((fam) => {
                    const isScoped = selectedFamilyIds.includes(fam.familyId);
                    const active = fam.activeVersion;
                    return (
                      <li
                        key={fam.familyId}
                        className={`rounded-xl border p-2.5 transition ${
                          isScoped
                            ? 'border-sky-500/50 bg-sky-500/10'
                            : 'border-slate-800 bg-slate-950/60 hover:border-slate-700'
                        }`}
                      >
                        <div className="flex items-start justify-between gap-2">
                          <button
                            type="button"
                            onClick={() => toggleFamilyScope(fam.familyId)}
                            aria-pressed={isScoped}
                            aria-label={`Scope chat to ${fam.title}`}
                            className="flex min-w-0 flex-1 items-start gap-2 text-left"
                          >
                            {isScoped ? (
                              <CheckSquare className="mt-0.5 h-4 w-4 shrink-0 text-sky-400" aria-hidden="true" />
                            ) : (
                              <Square className="mt-0.5 h-4 w-4 shrink-0 text-slate-600" aria-hidden="true" />
                            )}
                            <div className="min-w-0">
                              <div className="flex items-center gap-1.5">
                                <span className="truncate text-xs font-semibold text-slate-100">{fam.title}</span>
                                <span className="shrink-0 rounded bg-emerald-500/20 px-1.5 py-0.5 text-[10px] font-semibold text-emerald-300">
                                  v{active.version}
                                </span>
                              </div>
                              <div className="mt-1 flex flex-wrap items-center gap-2 text-[11px] text-slate-400">
                                <span>{active.pageCount}p</span>
                                {active.tableCount > 0 && (
                                  <span className="inline-flex items-center gap-0.5 text-amber-300">
                                    <Table2 className="h-3 w-3" aria-hidden="true" />
                                    {active.tableCount} tbl
                                  </span>
                                )}
                                {fam.versions.length > 1 && <span>{fam.versions.length} vers</span>}
                              </div>
                            </div>
                          </button>

                          <div className="flex shrink-0 items-center gap-1">
                            <button
                              type="button"
                              aria-label={`Inspect brief and versions for ${fam.title}`}
                              onClick={() => setBriefFamily(fam)}
                              className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-800 hover:text-sky-300"
                            >
                              <Info className="h-3.5 w-3.5" aria-hidden="true" />
                            </button>
                            <button
                              type="button"
                              aria-label={`Upload newer version of ${fam.title}`}
                              onClick={() => handleOpenUpload(fam.familyId)}
                              className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-800 hover:text-emerald-300"
                            >
                              <Upload className="h-3.5 w-3.5" aria-hidden="true" />
                            </button>
                            <button
                              type="button"
                              aria-label={`Delete ${fam.title}`}
                              onClick={() => setDeleteTarget({ type: 'family', family: fam })}
                              className="rounded-lg p-1.5 text-slate-400 hover:bg-rose-500/20 hover:text-rose-300"
                            >
                              <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                            </button>
                          </div>
                        </div>
                      </li>
                    );
                  })}
                </ul>
              )}
            </section>

            <nav aria-label="Chat history" className="border-t border-slate-800 pt-4">
              <div className="mb-2 flex items-center justify-between">
                <h2 className="text-xs font-semibold uppercase tracking-wider text-slate-400">Conversations</h2>
                <button
                  type="button"
                  onClick={handleNewChat}
                  className="inline-flex items-center gap-1 rounded-lg bg-slate-800 px-2 py-1 text-[11px] font-medium text-slate-200 hover:bg-slate-700"
                >
                  <MessageSquarePlus className="h-3 w-3" aria-hidden="true" />
                  New chat
                </button>
              </div>
              {sessions.length === 0 ? (
                <p className="text-xs text-slate-500">Your questions and verified answers will appear here.</p>
              ) : (
                <ul className="space-y-1">
                  {sessions.map((s) => (
                    <li key={s.id} className="group flex items-center gap-1">
                      <button
                        type="button"
                        onClick={() => handleSelectSession(s.id)}
                        className={`flex-1 truncate rounded-lg px-2.5 py-1.5 text-left text-xs transition ${
                          activeSessionId === s.id
                            ? 'bg-slate-800 font-medium text-sky-300'
                            : 'text-slate-300 hover:bg-slate-800/60'
                        }`}
                      >
                        {s.title}
                      </button>
                      <button
                        type="button"
                        aria-label={`Delete conversation ${s.title}`}
                        onClick={() => handleDeleteSession(s.id)}
                        className="rounded p-1 text-slate-500 opacity-0 transition hover:bg-rose-500/20 hover:text-rose-300 group-hover:opacity-100 focus:opacity-100"
                      >
                        <Trash2 className="h-3 w-3" aria-hidden="true" />
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </nav>
          </div>
        </aside>

        {/* Center Main: Grounded Chat Workspace */}
        <main id="chat-main" tabIndex={-1} className="flex min-h-0 flex-col bg-slate-950">
          <div className="flex items-center justify-between border-b border-slate-800/80 px-4 py-2.5 text-xs text-slate-400">
            <span>
              {selectedFamilyIds.length > 0
                ? `Searching ${selectedFamilyIds.length} selected document${selectedFamilyIds.length === 1 ? '' : 's'} (active versions only)`
                : `Searching all ${documents.length} active document${documents.length === 1 ? '' : 's'} (superseded versions excluded)`}
            </span>
            <span className="hidden sm:inline text-slate-500">Strict grounding · Untrusted-doc injection guard</span>
          </div>

          {statusBanner && (
            <div
              role={statusBanner.kind === 'error' ? 'alert' : 'status'}
              className={`mx-4 mt-3 flex items-center justify-between rounded-xl border px-3.5 py-2 text-xs ${
                statusBanner.kind === 'error'
                  ? 'border-rose-500/40 bg-rose-500/10 text-rose-200'
                  : 'border-sky-500/30 bg-sky-500/10 text-sky-200'
              }`}
            >
              <span>{statusBanner.text}</span>
              <button
                type="button"
                onClick={() => setStatusBanner(null)}
                className="ml-3 text-xs underline opacity-80 hover:opacity-100"
              >
                Dismiss
              </button>
            </div>
          )}

          <div className="flex-1 overflow-y-auto px-4 py-5 sm:px-6">
            {messages.length === 0 ? (
              <div className="mx-auto flex max-w-2xl flex-col items-center justify-center py-12 text-center">
                <h1 className="text-2xl font-bold text-slate-100">Chat with your private documents</h1>
                <p className="mt-2 max-w-lg text-sm leading-relaxed text-slate-400">
                  Ask specific questions about clauses, metrics, or tables. Answers only come from active document
                  versions and cite their exact page and source snippet.
                </p>

                {suggestedChips.length > 0 ? (
                  <div className="mt-6 w-full space-y-2 text-left">
                    <p className="flex items-center justify-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-slate-400">
                      <Sparkles className="h-3.5 w-3.5 text-sky-400" aria-hidden="true" />
                      Suggested questions from your documents
                    </p>
                    <div className="grid gap-2 sm:grid-cols-2">
                      {suggestedChips.map((chip, idx) => (
                        <button
                          key={idx}
                          type="button"
                          onClick={() => void submitQuestion(chip)}
                          className="rounded-xl border border-slate-800 bg-slate-900/70 p-3 text-left text-xs leading-relaxed text-slate-200 transition hover:border-sky-500/40 hover:bg-sky-500/10"
                        >
                          {chip}
                        </button>
                      ))}
                    </div>
                  </div>
                ) : (
                  <button
                    type="button"
                    onClick={() => handleOpenUpload(undefined)}
                    className="mt-6 inline-flex items-center gap-2 rounded-xl border border-sky-500/40 bg-sky-500/10 px-4 py-2.5 text-sm font-medium text-sky-300 hover:bg-sky-500/20"
                  >
                    <Upload className="h-4 w-4" aria-hidden="true" />
                    Upload your first document
                  </button>
                )}
              </div>
            ) : (
              <div className="mx-auto max-w-3xl space-y-5">
                {messages.map((msg) => (
                  <article
                    key={msg.id}
                    className={`rounded-2xl p-4 ${
                      msg.role === 'user'
                        ? 'ml-auto max-w-[85%] border border-sky-500/30 bg-sky-500/10 text-slate-100'
                        : 'border border-slate-800 bg-slate-900/80 text-slate-100'
                    }`}
                  >
                    <div className="mb-1.5 flex items-center justify-between gap-2 text-[11px] font-semibold uppercase tracking-wider text-slate-400">
                      <span>{msg.role === 'user' ? user.name : 'Grounded Answer'}</span>
                      {msg.abstained && (
                        <span className="inline-flex items-center gap-1 rounded-full bg-amber-500/20 px-2 py-0.5 text-[10px] font-semibold normal-case text-amber-300">
                          <AlertTriangle className="h-3 w-3" aria-hidden="true" />
                          Abstained · Not in active docs
                        </span>
                      )}
                    </div>

                    <MarkdownRenderer
                      content={msg.content}
                      citations={msg.citations}
                      activeCitationKey={activeCitationKey}
                      onSelectCitation={(c) => {
                        setLatestCitations(msg.citations);
                        setSelectedCitation(c);
                      }}
                    />

                    {msg.role === 'assistant' && msg.citations.length > 0 && (
                      <div className="mt-3 flex flex-wrap gap-1.5 border-t border-slate-800/80 pt-2.5">
                        {msg.citations.map((c) => {
                          const key = `${c.chunkId}:${c.index}`;
                          const active = activeCitationKey === key;
                          return (
                            <button
                              key={key}
                              type="button"
                              onClick={() => {
                                setLatestCitations(msg.citations);
                                setSelectedCitation(c);
                              }}
                              className={`inline-flex items-center gap-1.5 rounded-lg border px-2 py-1 text-[11px] transition ${
                                active
                                  ? 'border-sky-400 bg-sky-500/20 text-sky-200'
                                  : 'border-slate-700/80 bg-slate-950/70 text-slate-300 hover:border-slate-600'
                              }`}
                            >
                              <FileText className="h-3 w-3 text-sky-400" aria-hidden="true" />
                              <span className="font-semibold">[{c.index}]</span>
                              <span className="max-w-[140px] truncate">{c.documentTitle}</span>
                              <span className="text-slate-400">
                                v{c.version} · p.{c.pageNumber}
                              </span>
                            </button>
                          );
                        })}
                      </div>
                    )}
                  </article>
                ))}
                {asking && (
                  <div className="rounded-2xl border border-slate-800 bg-slate-900/60 p-4 text-xs text-slate-400">
                    Searching active documents and verifying citations...
                  </div>
                )}
                <div ref={messagesEndRef} />
              </div>
            )}
          </div>

          <form
            onSubmit={(e) => {
              e.preventDefault();
              void submitQuestion(question);
            }}
            className="border-t border-slate-800 bg-slate-900/60 p-3.5 sm:px-6"
          >
            <div className="mx-auto flex max-w-3xl items-end gap-2.5">
              <div className="flex-1">
                <label htmlFor="chat-question-input" className="visually-hidden">
                  Ask a question about your active documents
                </label>
                <textarea
                  id="chat-question-input"
                  name="question"
                  rows={2}
                  value={question}
                  onChange={(e) => setQuestion(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
                      e.preventDefault();
                      void submitQuestion(question);
                    }
                  }}
                  placeholder={
                    documents.length === 0
                      ? 'Upload a document first, then ask a question...'
                      : 'Ask a question across your active documents (Enter to send, Shift+Enter for newline)...'
                  }
                  className="w-full resize-y rounded-xl border border-slate-700 bg-slate-950 px-3.5 py-2.5 text-sm text-slate-100 placeholder-slate-500 focus:border-sky-400 focus:outline-none"
                />
              </div>
              <button
                type="submit"
                disabled={asking}
                className="inline-flex h-11 shrink-0 items-center gap-1.5 rounded-xl bg-sky-500 px-4 text-sm font-semibold text-slate-950 transition hover:bg-sky-400 disabled:opacity-60"
              >
                <Send className="h-4 w-4" aria-hidden="true" />
                Ask
              </button>
            </div>
          </form>
        </main>

        {/* Right Panel: Source Inspector */}
        <SourceInspector
          citation={selectedCitation}
          availableCitations={latestCitations}
          onSelectCitation={setSelectedCitation}
        />
      </div>

      <DocumentBriefDialog
        family={briefFamily}
        onClose={() => setBriefFamily(null)}
        onAskQuestion={(q, fid) => void submitQuestion(q, [fid])}
        onUploadNewVersion={(fid) => handleOpenUpload(fid)}
        onActivateVersion={(docId) => void handleActivateVersion(docId)}
        onRequestDeleteVersion={(documentId, label) =>
          setDeleteTarget({ type: 'version', documentId, label })
        }
      />

      <DeleteConfirmDialog
        target={deleteTarget}
        busy={deleting}
        onCancel={() => setDeleteTarget(null)}
        onConfirm={() => void handleConfirmDelete()}
      />
    </div>
  );
}
