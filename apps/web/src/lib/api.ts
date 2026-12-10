import type {
  AskResponseDTO,
  ChatMessageDTO,
  ChatSessionDTO,
  DocumentFamilyGroup,
  EngineInfoDTO,
  UserProfile,
} from '@virallens/shared';

async function requestJson<T>(url: string, init?: RequestInit): Promise<T> {
  const res = await fetch(url, {
    credentials: 'include',
    ...init,
  });
  const data = (await res.json().catch(() => ({}))) as T & { error?: string };
  if (!res.ok) {
    throw new Error(data.error || `Request failed (${res.status})`);
  }
  return data;
}

export const api = {
  health: () => requestJson<{ status: string; engine: EngineInfoDTO }>('/api/health'),

  me: () => requestJson<{ user: UserProfile }>('/api/auth/me'),

  register: (payload: { name: string; email: string; password: string }) =>
    requestJson<{ user: UserProfile }>('/api/auth/register', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    }),

  login: (payload: { email: string; password: string }) =>
    requestJson<{ user: UserProfile }>('/api/auth/login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    }),

  logout: () =>
    requestJson<{ ok: boolean }>('/api/auth/logout', {
      method: 'POST',
    }),

  listDocuments: () => requestJson<{ documents: DocumentFamilyGroup[] }>('/api/documents'),

  uploadDocument: async (file: File, familyId?: string): Promise<{ document: DocumentFamilyGroup }> => {
    const form = new FormData();
    form.append('file', file);
    if (familyId) form.append('familyId', familyId);
    return requestJson<{ document: DocumentFamilyGroup }>('/api/documents/upload', {
      method: 'POST',
      body: form,
    });
  },

  activateVersion: (documentId: string) =>
    requestJson<{ document: DocumentFamilyGroup }>(`/api/documents/versions/${documentId}/activate`, {
      method: 'POST',
    }),

  deleteFamily: (familyId: string) =>
    requestJson<{ deleted: boolean }>(`/api/documents/${familyId}`, {
      method: 'DELETE',
    }),

  deleteVersion: (documentId: string) =>
    requestJson<{ deleted: boolean; familyDeleted: boolean }>(`/api/documents/versions/${documentId}`, {
      method: 'DELETE',
    }),

  listSessions: () => requestJson<{ sessions: ChatSessionDTO[] }>('/api/chat/sessions'),

  getSessionMessages: (sessionId: string) =>
    requestJson<{ messages: ChatMessageDTO[] }>(`/api/chat/sessions/${sessionId}/messages`),

  deleteSession: (sessionId: string) =>
    requestJson<{ deleted: boolean }>(`/api/chat/sessions/${sessionId}`, {
      method: 'DELETE',
    }),

  ask: (payload: { question: string; sessionId?: string; documentFamilyIds?: string[] }) =>
    requestJson<AskResponseDTO>('/api/chat/ask', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    }),
};
