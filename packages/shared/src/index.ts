import { z } from 'zod';

export const RegisterSchema = z.object({
  name: z.string().trim().min(1, 'Name is required').max(80),
  email: z.string().trim().email('Valid email is required').toLowerCase(),
  password: z.string().min(8, 'Password must be at least 8 characters').max(128),
});

export const LoginSchema = z.object({
  email: z.string().trim().email('Valid email is required').toLowerCase(),
  password: z.string().min(1, 'Password is required').max(128),
});

export const AskSchema = z.object({
  question: z.string().trim().min(1, 'Question cannot be empty').max(4000),
  sessionId: z.string().uuid().optional(),
  documentFamilyIds: z.array(z.string().uuid()).optional(),
});

export type RegisterInput = z.infer<typeof RegisterSchema>;
export type LoginInput = z.infer<typeof LoginSchema>;
export type AskInput = z.infer<typeof AskSchema>;

export interface UserProfile {
  id: string;
  name: string;
  email: string;
  createdAt: string;
}

export interface DocumentBrief {
  overview: string;
  headings: string[];
  tableCount: number;
  pageCount: number;
  wordCount: number;
  suggestedQuestions: string[];
}

export interface DocumentVersionSummary {
  id: string;
  familyId: string;
  version: number;
  filename: string;
  mimeType: string;
  sizeBytes: number;
  isActive: boolean;
  chunkCount: number;
  tableCount: number;
  pageCount: number;
  sha256: string;
  brief: DocumentBrief;
  createdAt: string;
}

export interface DocumentFamilyGroup {
  familyId: string;
  title: string;
  activeVersion: DocumentVersionSummary;
  versions: DocumentVersionSummary[];
}

export interface Citation {
  index: number;
  chunkId: string;
  documentId: string;
  familyId: string;
  documentTitle: string;
  filename: string;
  version: number;
  pageNumber: number;
  sectionHeading: string | null;
  isTable: boolean;
  snippet: string;
  fullText: string;
  score: number;
}

export interface ChatMessageDTO {
  id: string;
  sessionId: string;
  role: 'user' | 'assistant';
  content: string;
  abstained: boolean;
  citations: Citation[];
  providerUsed: string | null;
  createdAt: string;
}

export interface ChatSessionDTO {
  id: string;
  title: string;
  createdAt: string;
  updatedAt: string;
}

export interface AskResponseDTO {
  sessionId: string;
  userMessage: ChatMessageDTO;
  assistantMessage: ChatMessageDTO;
  searchedDocumentCount: number;
  retrievalConfidence: number;
}

export interface EngineInfoDTO {
  provider: 'openai' | 'gemini' | 'openai_compatible' | 'local';
  chatModel: string;
  embedModel: string;
  modeLabel: string;
}
