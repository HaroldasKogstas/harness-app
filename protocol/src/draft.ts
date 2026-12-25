import { z } from 'zod';
import { tabOwnsDraft } from './tabs.ts';

export const DraftPart = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('text'), text: z.string() }),
  z.object({ kind: z.literal('paste'), id: z.number().int().min(1), text: z.string() }),
  z.object({ kind: z.literal('file'), text: z.literal(''), name: z.string(), path: z.string().min(1), size: z.number().int().min(0), mime: z.string() }),
]);

const addedText = 2_000_000;

export const AddedParts = z
  .array(z.discriminatedUnion('kind', [z.object({ kind: z.literal('text'), text: z.string().max(addedText) }), z.object({ kind: z.literal('paste'), id: z.number().int().min(1), text: z.string().max(addedText) })]))
  .min(1)
  .max(200)
  .refine((parts) => parts.reduce((sum, part) => sum + part.text.length, 0) <= addedText);

export type AddedParts = z.infer<typeof AddedParts>;

export type FilePart = Extract<DraftPart, { kind: 'file' }>;

const sentImages: ReadonlySet<string> = new Set(['image/png', 'image/jpeg', 'image/gif', 'image/webp']);

export const fileKind = (file: Pick<FilePart, 'mime'>): 'image' | 'audio' | 'other' => (sentImages.has(file.mime) ? 'image' : file.mime.startsWith('audio/') ? 'audio' : 'other');

export type DraftPart = z.infer<typeof DraftPart>;

export const Draft = z.object({ parts: z.array(DraftPart), cursor: z.number().int().min(0) });

export type Draft = z.infer<typeof Draft>;

export const DraftBy = z.object({ page: z.string().min(1).max(80), n: z.number().int() });

export type DraftBy = z.infer<typeof DraftBy>;

export const emptyDraft: Draft = { parts: [], cursor: 0 };

export const draftOwner = (tab: { id: string; sessionId: string | null; page: { id: string } | null }): string => (tab.sessionId === null || tabOwnsDraft(tab) ? `tab:${tab.id}` : tab.sessionId);

const hidden = /(?!(?<=[\p{Extended_Pictographic}\u{FE0F}\u{1F3FB}-\u{1F3FF}])\u200D(?=\p{Extended_Pictographic}))[\u00AD\u180E\u200B-\u200F\u202A-\u202E\u2060-\u2064\u2066-\u2069\uFEFF]/gu;

export const lineCount = (text: string): number => text.split(/\r?\n/).length;

export const isLongPaste = (text: string): boolean => text.length > 800 || lineCount(text) > 3;

export const pasteLabel = (id: number, text: string): string => `Pasted text #${id} · ${lineCount(text)} lines`;

export function draftText(parts: readonly DraftPart[]): string {
  return parts.map((part) => part.text).join('');
}

export function fileNames(parts: readonly DraftPart[]): string {
  const names = parts.flatMap((part) => (part.kind === 'file' ? [part.name] : []));
  return names.length > 2 ? `${names.length} files` : names.join(', ');
}

function leadingText(parts: readonly DraftPart[]): string {
  const first = parts.find((part) => part.kind !== 'file');
  return first?.kind === 'text' ? first.text : '';
}

export const isShell = (parts: readonly DraftPart[]): boolean => leadingText(parts).startsWith('!');

export const isCommand = (parts: readonly DraftPart[]): boolean => /^[/!]/.test(leadingText(parts));

export const draftAtEnd = (parts: readonly DraftPart[]): Draft => ({ parts: [...parts], cursor: parts.reduce((sum, part) => sum + (part.kind === 'text' ? part.text.length : 1), 0) });

export function joinDrafts(kept: Draft, added: Draft): Draft {
  if (draftText(kept.parts).trim() === '' && !kept.parts.some((part) => part.kind === 'file')) return draftAtEnd(added.parts);
  const shift = Math.max(0, ...kept.parts.map((part) => (part.kind === 'paste' ? part.id : 0)));
  const parts: DraftPart[] = [];
  for (const part of [...kept.parts, { kind: 'text', text: '\n\n' } as const, ...added.parts.map((part) => (part.kind === 'paste' ? { ...part, id: part.id + shift } : part))]) {
    const last = parts.at(-1);
    if (part.kind === 'text' && last?.kind === 'text') parts[parts.length - 1] = { kind: 'text', text: last.text + part.text };
    else parts.push(part);
  }
  return draftAtEnd(parts);
}

export function draftOf(text: string): Draft {
  return { parts: text === '' ? [] : [{ kind: 'text', text }], cursor: text.length };
}

export const lineFeeds = (text: string): string => text.replace(/\r\n?/g, '\n');

export function withLineFeeds(draft: Draft): Draft {
  let at = 0;
  let cursor = draft.cursor;
  const parts = draft.parts.map((part): DraftPart => {
    if (part.kind !== 'text') {
      at += 1;
      return part.kind === 'paste' ? { ...part, text: lineFeeds(part.text) } : part;
    }
    const before = draft.cursor - at;
    at += part.text.length;
    return {
      ...part,
      text: part.text.replace(/\r\n?/g, (found: string, offset: number) => {
        if (found.length === 2 && offset < before) cursor -= 1;
        return '\n';
      }),
    };
  });
  return { parts, cursor };
}

export function cleanHidden(parts: readonly DraftPart[]): { parts: DraftPart[]; removed: number } {
  let removed = 0;
  const clean = parts.map((part) => {
    if (part.kind !== 'text') return part;
    const text = part.text.replace(hidden, () => {
      removed++;
      return '';
    });
    return { ...part, text };
  });
  return { parts: clean, removed };
}
