import { z } from 'zod';

export type GapStatus = 'open' | 'answered' | 'already_there' | 'ignored';
/** Folders and a file name, such as `tarifs/abonnements.md`. */
export const kbPath = z
  .string()
  .trim()
  .max(240)
  .regex(/^(?!.*(?:^|\/)\.{1,2}(?:\/|$))[^\\/\0]+(?:\/[^\\/\0]+)*\.md$/u, 'folder/page.md');

export const kbDocumentInput = z.object({
  path: kbPath,
  title: z.string().trim().min(1).max(160),
  say: z.string().trim().max(1200).default(''),
  body: z.string().max(100_000).default(''),
  questions: z.string().max(4000).default(''),
  kind: z.enum(['page', 'method']).default('page'),
  internal: z.boolean().default(false),
});
/** `version`: the one the person started from. Refused with a 409 if somebody saved since. */
export const kbUpdateInput = kbDocumentInput.extend({ version: z.number().int().min(1) });
export const kbRestoreInput = z.object({ version: z.number().int().min(1) });
export const kbImportUrlInput = z.object({ url: z.url() });
export const kbAskInput = z.object({ question: z.string().trim().min(3).max(600) });
export const kbGapInput = z.object({
  status: z.enum(['open', 'answered', 'already_there', 'ignored']),
  documentId: z.uuid().nullable().optional(),
});

export interface KbTreeItem {
  id: string;
  path: string;
  title: string;
  kind: 'page' | 'method';
  internal: boolean;
  updatedAt: string;
}
export interface KbDocumentView extends KbTreeItem {
  say: string;
  body: string;
  questions: string;
  version: number;
  updatedBy: string | null;
  source: { kind: 'manual' | 'file' | 'web'; from?: string; at?: string } | null;
  /** Calls where a customer asked for what this page answers. */
  asked: number;
}
export interface KbVersionView {
  version: number;
  title: string;
  say: string;
  body: string;
  by: string | null;
  reason: 'edit' | 'import' | 'restore';
  at: string;
}
export interface KbSearchHit {
  id: string;
  path: string;
  title: string;
  say: string;
  /** Text around the words found. The words are between \u0001 and \u0002. */
  excerpt: string;
  internal: boolean;
}
export interface KbDraft {
  path: string;
  title: string;
  body: string;
  source: { kind: 'file' | 'web'; from: string };
  /** A page already has this path. */
  exists: boolean;
}
export interface KbAnswer {
  /** Null: not in the knowledge base. */
  answer: string | null;
  sources: { documentId: string; path: string; title: string; quote: string }[];
}
export interface KbGapView {
  id: string;
  question: string;
  status: GapStatus;
  documentId: string | null;
  calls: { callId: string; quote: string; atMs: number; at: string }[];
}
