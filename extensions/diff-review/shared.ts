import { defineShared, z } from '@harness/extension-api';

const counts = z.object({ files: z.number().int(), added: z.number().int(), removed: z.number().int() });

const file = z.object({
  path: z.string(),
  hunks: z.array(z.object({ oldStart: z.number(), oldLines: z.number(), newStart: z.number(), newLines: z.number(), lines: z.array(z.string()) })),
  added: z.number().int(),
  removed: z.number().int(),
  created: z.boolean(),
  deleted: z.boolean(),
  partial: z.boolean(),
  subagent: z.boolean(),
  subagentOnly: z.boolean(),
  outside: z.boolean(),
  binary: z.object({ oldSize: z.number(), newSize: z.number(), large: z.literal(true).optional() }).nullable(),
});

const comment = z.object({ id: z.string().min(1), path: z.string(), from: z.number().int().nullable(), to: z.number().int().nullable(), side: z.object({ from: z.enum(['old', 'new']), to: z.enum(['old', 'new']) }).optional(), diff: z.string(), diffId: z.string().optional(), quote: z.array(z.string()), text: z.string() });

export const shared = defineShared({
  about: { title: 'Diff review', adds: 'The Diff pane next to the chat, its button in the chat header, and the changed lines under a reply.' },
  data: {
    counts: { scope: 'session', schema: z.object({ session: counts.extend({ names: z.array(z.string()) }), turns: z.record(z.string(), counts) }).nullable() },
    diffs: {
      scope: 'session',
      schema: z.object({ folder: z.string().nullable().default(null), incognito: z.literal(true).optional(), session: z.array(file), turns: z.array(z.object({ id: z.string(), index: z.number().int(), prompt: z.string(), tools: z.array(z.string()), files: z.array(file) })) }).nullable(),
    },
    git: { scope: 'session', schema: z.object({ uncommitted: z.array(file), branch: z.array(file).nullable() }).nullable() },
    comments: { scope: 'session', schema: z.array(comment) },
  },
  actions: {
    saveComment: { input: z.object({ sessionId: z.string().min(1), comment }), output: z.null() },
    removeComments: { input: z.object({ sessionId: z.string().min(1), ids: z.array(z.string()) }), output: z.null() },
    openInRider: { input: z.object({ sessionId: z.string().min(1), diff: z.string().min(1), file: z.string().min(1) }), output: z.object({ error: z.string().nullable() }) },
    rewindPreview: { input: z.object({ sessionId: z.string().min(1), prompt: z.string().min(1) }), output: z.array(file).nullable(), read: true },
  },
});

export type PaneView = { diff: string; file?: string; tool?: string };

export const paneViewOf = (state: unknown): PaneView => {
  const value = typeof state === 'object' && state !== null ? (state as Record<string, unknown>) : {};
  return {
    diff: typeof value.diff === 'string' ? value.diff : 'session',
    ...(typeof value.file === 'string' ? { file: value.file } : {}),
    ...(typeof value.tool === 'string' ? { tool: value.tool } : {}),
  };
};

export const countText = (added: number, removed: number): string => [...(added > 0 ? [`+${added}`] : []), ...(removed > 0 ? [`−${removed}`] : [])].join(' ');

export const collapsedAtStart = (file: { path: string; added: number; removed: number }): boolean => /\.(meta|unity|prefab)$/i.test(file.path) || file.added + file.removed > 500;

export function folderIn(path: string, root: string | null): string {
  const folder = path.split(/[\\/]/).slice(0, -1);
  const base = root?.split(/[\\/]/).filter((part) => part !== '') ?? [];
  const inside = base.length > 0 && base.every((part, at) => part.toLowerCase() === folder[at]?.toLowerCase());
  return (inside ? folder.slice(base.length) : folder).join('\\');
}
