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

/** Folders are the beginning of a path: they have no row of their own. */
export const kbFolder = z
  .string()
  .trim()
  .max(230)
  .regex(/^(?!.*(?:^|\/)\.{1,2}(?:\/|$))[^\\/\0]+(?:\/[^\\/\0]+)*$/u, 'folder/folder');
export const kbMoveFolderInput = z.object({ path: kbFolder, to: kbFolder });
export const kbRemoveFolderInput = z.object({ path: kbFolder });
export const kbStarterInput = z.object({ language: z.enum(['fr', 'en']) });
/** The pages a person kept after reading the drafts of an import. All are saved, or none. */
export const kbImportInput = z.object({
  pages: z
    .array(
      kbDocumentInput.extend({
        source: z.object({ kind: z.enum(['file', 'web']), from: z.string().max(2000) }).optional(),
      }),
    )
    .min(1)
    .max(2000),
  /** Whether pages that already have the same path get a new version. Otherwise they are a 409. */
  replace: z.boolean().default(false),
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
  say: string;
  body: string;
  questions: string;
  kind: 'page' | 'method';
  internal: boolean;
  source: { kind: 'file' | 'web'; from: string };
  /** A page already has this path. */
  exists: boolean;
}
export interface KbImportView {
  drafts: KbDraft[];
  /** Files we could not turn into a page, and why. */
  skipped: { name: string; reason: string }[];
}
export interface KbAnswer {
  /** Null: not in the knowledge base. */
  answer: string | null;
  /** Found only in pages marked internal: for the salesperson, never to be read to the customer. */
  internal: boolean;
  sources: { documentId: string; path: string; title: string; quote: string }[];
}
export interface KbGapView {
  id: string;
  question: string;
  status: GapStatus;
  documentId: string | null;
  calls: { callId: string; quote: string; recordingId: string | null; atMs: number; at: string }[];
}
