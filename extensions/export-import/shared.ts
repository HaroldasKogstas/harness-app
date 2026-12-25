import { defineShared, z } from '@harness/extension-api';

export const Format = z.enum(['markdown', 'bundle']);

export type Format = z.infer<typeof Format>;

const Link = z.union([z.object({ kind: z.literal('fork'), source: z.string(), forkPoint: z.string().nullable() }), z.object({ kind: z.literal('child'), parent: z.string() })]);

const ImportPlan = z.object({
  kind: z.enum(['bundle', 'jsonl']),
  sessionId: z.string(),
  name: z.string().nullable(),
  origin: z.enum(['app', 'cli', 'rider', 'harness']),
  device: z.string().nullable(),
  link: Link.nullable(),
  engineVersion: z.string().nullable(),
  cwd: z.string().nullable(),
  size: z.number(),
  file: z.string(),
  folder: z.string().nullable(),
  taken: z.boolean(),
});

export const contentLimit = 20 * 1024 * 1024;

const Data = z.string().max(Math.ceil(contentLimit / 3) * 4);

export const shared = defineShared({
  about: { title: 'Export and import', adds: 'Export as Markdown, Export as bundle, and Import Session.' },
  actions: {
    defaults: { input: z.object({ sessionId: z.string(), format: Format }), output: z.object({ menu: z.string(), cli: z.string() }), read: true },
    write: { input: z.object({ sessionId: z.string(), format: Format, file: z.string(), from: z.enum(['menu', 'slash', 'slash-dialog']) }), output: z.object({ path: z.string() }) },
    content: { input: z.object({ sessionId: z.string(), format: Format }), output: z.object({ name: z.string().max(300), data: Data }), read: true },
    place: { input: z.object({ name: z.string().max(300), format: Format }), output: z.object({ file: z.string() }) },
    save: { input: z.object({ file: z.string().min(1).max(1000), data: Data }), output: z.object({ path: z.string() }) },
    text: { input: z.object({ sessionId: z.string() }), output: z.object({ text: z.string() }), read: true },
    inspect: { input: z.object({ file: z.string() }), output: ImportPlan },
    run: { input: z.object({ file: z.string(), folder: z.string(), copy: z.boolean() }), output: z.object({ sessionId: z.string() }) },
  },
});
