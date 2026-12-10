'use client';

import React, { useEffect, useState } from 'react';
import type { EngineInfoDTO, UserProfile } from '@virallens/shared';
import { AuthView } from '@/components/AuthView';
import { WorkspaceShell } from '@/components/WorkspaceShell';
import { api } from '@/lib/api';

export default function HomePage() {
  const [user, setUser] = useState<UserProfile | null>(null);
  const [engine, setEngine] = useState<EngineInfoDTO | null>(null);
  const [checking, setChecking] = useState(true);

  useEffect(() => {
    let active = true;
    (async () => {
      try {
        const [healthRes, meRes] = await Promise.allSettled([api.health(), api.me()]);
        if (!active) return;
        if (healthRes.status === 'fulfilled') {
          setEngine(healthRes.value.engine);
        }
        if (meRes.status === 'fulfilled') {
          setUser(meRes.value.user);
        }
      } finally {
        if (active) setChecking(false);
      }
    })();
    return () => {
      active = false;
    };
  }, []);

  if (checking) {
    return (
      <main className="flex min-h-screen items-center justify-center bg-slate-950 text-sm text-slate-400">
        Loading ViralLens DocChat...
      </main>
    );
  }

  if (!user) {
    return <AuthView onAuthenticated={(u) => setUser(u)} />;
  }

  return <WorkspaceShell user={user} engine={engine} onLoggedOut={() => setUser(null)} />;
}
