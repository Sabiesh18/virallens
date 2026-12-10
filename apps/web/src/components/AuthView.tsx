'use client';

import React, { useRef, useState } from 'react';
import { Eye, EyeOff, FileCheck2, Lock, ShieldCheck, Table2 } from 'lucide-react';
import type { UserProfile } from '@virallens/shared';
import { api } from '@/lib/api';

interface AuthViewProps {
  onAuthenticated: (user: UserProfile) => void;
}

export function AuthView({ onAuthenticated }: AuthViewProps) {
  const [mode, setMode] = useState<'login' | 'register'>('register');
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const nameRef = useRef<HTMLInputElement>(null);
  const emailRef = useRef<HTMLInputElement>(null);
  const passwordRef = useRef<HTMLInputElement>(null);

  const handleSubmit = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    setError(null);

    if (mode === 'register' && !name.trim()) {
      setError('Please enter your name.');
      nameRef.current?.focus();
      return;
    }
    if (!email.trim() || !email.includes('@')) {
      setError('Please enter a valid email address.');
      emailRef.current?.focus();
      return;
    }
    if (password.length < (mode === 'register' ? 8 : 1)) {
      setError(mode === 'register' ? 'Password must be at least 8 characters.' : 'Please enter your password.');
      passwordRef.current?.focus();
      return;
    }

    setSubmitting(true);
    try {
      const res =
        mode === 'register'
          ? await api.register({ name: name.trim(), email: email.trim(), password })
          : await api.login({ email: email.trim(), password });
      onAuthenticated(res.user);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Authentication failed');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <main className="mx-auto flex min-h-screen max-w-5xl flex-col justify-center px-4 py-10 sm:px-6 lg:px-8">
      <div className="grid gap-10 lg:grid-cols-2 lg:items-center">
        <section aria-labelledby="hero-heading" className="space-y-6">
          <div className="inline-flex items-center gap-2 rounded-full border border-sky-500/30 bg-sky-500/10 px-3 py-1 text-xs font-medium text-sky-300">
            <ShieldCheck className="h-3.5 w-3.5" aria-hidden="true" />
            Private Grounded Document Intelligence
          </div>
          <h1 id="hero-heading" className="text-3xl font-bold tracking-tight text-slate-50 sm:text-4xl">
            Ask real questions across your documents. Verify every answer.
          </h1>
          <p className="text-base leading-relaxed text-slate-300">
            Built for contracts, policies, manuals, and table-heavy PDFs where guessing is unacceptable.
          </p>
          <ul className="space-y-3 text-sm text-slate-300">
            <li className="flex items-start gap-3">
              <FileCheck2 className="mt-0.5 h-4 w-4 shrink-0 text-sky-400" aria-hidden="true" />
              <span>
                <strong className="text-slate-100">Verifiable citations &amp; abstention:</strong> Every answer links to
                the exact page, section, and snippet—or abstains when evidence is missing.
              </span>
            </li>
            <li className="flex items-start gap-3">
              <Table2 className="mt-0.5 h-4 w-4 shrink-0 text-sky-400" aria-hidden="true" />
              <span>
                <strong className="text-slate-100">Table-preserving parsing:</strong> Reconstructs PDF and DOCX tables
                with column headers intact using hybrid BM25 + semantic search.
              </span>
            </li>
            <li className="flex items-start gap-3">
              <Lock className="mt-0.5 h-4 w-4 shrink-0 text-sky-400" aria-hidden="true" />
              <span>
                <strong className="text-slate-100">Version-locked &amp; hard-deleted:</strong> Superseded versions never
                leak into answers, and deleted documents are purged from disk, vectors, and FTS5.
              </span>
            </li>
          </ul>
        </section>

        <section
          aria-labelledby="auth-form-heading"
          className="rounded-2xl border border-slate-800 bg-slate-900/80 p-6 shadow-2xl sm:p-8"
        >
          <div className="mb-6 flex rounded-xl border border-slate-800 bg-slate-950 p-1" role="tablist" aria-label="Authentication mode">
            <button
              type="button"
              role="tab"
              aria-selected={mode === 'register'}
              onClick={() => {
                setMode('register');
                setError(null);
              }}
              className={`flex-1 rounded-lg py-2 text-sm font-medium transition ${
                mode === 'register' ? 'bg-sky-500 text-slate-950 shadow' : 'text-slate-300 hover:text-white'
              }`}
            >
              Create account
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={mode === 'login'}
              onClick={() => {
                setMode('login');
                setError(null);
              }}
              className={`flex-1 rounded-lg py-2 text-sm font-medium transition ${
                mode === 'login' ? 'bg-sky-500 text-slate-950 shadow' : 'text-slate-300 hover:text-white'
              }`}
            >
              Sign in
            </button>
          </div>

          <h2 id="auth-form-heading" className="mb-5 text-xl font-semibold text-slate-100">
            {mode === 'register' ? 'Create your private workspace' : 'Sign in to your workspace'}
          </h2>

          <form onSubmit={handleSubmit} method="POST" noValidate className="space-y-4">
            {mode === 'register' && (
              <div>
                <label htmlFor="auth-name" className="mb-1.5 block text-sm font-medium text-slate-200">
                  Full name <span aria-hidden="true" className="text-rose-400">*</span>
                </label>
                <input
                  ref={nameRef}
                  id="auth-name"
                  name="name"
                  type="text"
                  autoComplete="name"
                  required
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  className="min-h-12 w-full rounded-xl border border-slate-700 bg-slate-950 px-3.5 text-base text-slate-100 placeholder-slate-500 focus:border-sky-400 focus:outline-none"
                  placeholder="Alex Rivera"
                />
              </div>
            )}

            <div>
              <label htmlFor="auth-email" className="mb-1.5 block text-sm font-medium text-slate-200">
                Email <span aria-hidden="true" className="text-rose-400">*</span>
              </label>
              <input
                ref={emailRef}
                id="auth-email"
                name="email"
                type="email"
                inputMode="email"
                autoComplete={mode === 'register' ? 'email' : 'username'}
                autoCapitalize="none"
                autoCorrect="off"
                spellCheck={false}
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                className="min-h-12 w-full rounded-xl border border-slate-700 bg-slate-950 px-3.5 text-base text-slate-100 placeholder-slate-500 focus:border-sky-400 focus:outline-none"
                placeholder="alex@company.com"
              />
            </div>

            <div>
              <label htmlFor="auth-password" className="mb-1.5 block text-sm font-medium text-slate-200">
                Password <span aria-hidden="true" className="text-rose-400">*</span>
              </label>
              <div className="relative">
                <input
                  ref={passwordRef}
                  id="auth-password"
                  name="password"
                  type={showPassword ? 'text' : 'password'}
                  autoComplete={mode === 'register' ? 'new-password' : 'current-password'}
                  minLength={mode === 'register' ? 8 : 1}
                  aria-describedby={mode === 'register' ? 'password-hint' : undefined}
                  required
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  className="min-h-12 w-full rounded-xl border border-slate-700 bg-slate-950 pl-3.5 pr-12 text-base text-slate-100 placeholder-slate-500 focus:border-sky-400 focus:outline-none"
                />
                <button
                  type="button"
                  aria-pressed={showPassword}
                  aria-label={showPassword ? 'Hide password' : 'Show password'}
                  onClick={() => setShowPassword((v) => !v)}
                  className="absolute right-2 top-1/2 -translate-y-1/2 rounded-lg p-2 text-slate-400 hover:bg-slate-800 hover:text-slate-100"
                >
                  {showPassword ? <EyeOff className="h-4 w-4" aria-hidden="true" /> : <Eye className="h-4 w-4" aria-hidden="true" />}
                </button>
              </div>
              {mode === 'register' && (
                <p id="password-hint" className="mt-1 text-xs text-slate-400">
                  Minimum 8 characters. Stored using salted scrypt hashing.
                </p>
              )}
            </div>

            {error && (
              <div role="alert" className="rounded-xl border border-rose-500/40 bg-rose-500/10 px-3.5 py-2.5 text-sm text-rose-200">
                {error}
              </div>
            )}

            <button
              type="submit"
              disabled={submitting}
              className="min-h-12 w-full rounded-xl bg-sky-500 px-4 py-2.5 text-sm font-semibold text-slate-950 transition hover:bg-sky-400 disabled:opacity-60"
            >
              {submitting
                ? mode === 'register'
                  ? 'Creating workspace...'
                  : 'Signing in...'
                : mode === 'register'
                  ? 'Create account & enter workspace'
                  : 'Sign in'}
            </button>
          </form>
        </section>
      </div>
    </main>
  );
}
