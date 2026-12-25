import { defineShared, z } from '@harness/extension-api';

export const shared = defineShared({
  about: { title: 'Session details', adds: 'Context, Environment, MCP servers, Background tasks, and Outputs in the rail.' },
  data: {
    tasks: {
      scope: 'session',
      schema: z
        .object({
          running: z.array(z.object({ id: z.string(), kind: z.enum(['shell', 'agent', 'workflow', 'monitor', 'loop', 'task']), name: z.string(), startedAt: z.number(), lastTool: z.string().nullable(), summary: z.string().nullable() })),
          finished: z.array(z.object({ id: z.string(), name: z.string(), status: z.enum(['completed', 'failed', 'stopped']), summary: z.string(), durationMs: z.number().nullable(), outputFile: z.string() })),
        })
        .nullable(),
    },
    mcp: {
      scope: 'session',
      schema: z.array(z.object({ name: z.string(), status: z.enum(['connected', 'failed', 'needs-auth', 'pending', 'disabled']), tools: z.number(), error: z.string().nullable() })).nullable(),
    },
    context: {
      scope: 'session',
      schema: z.object({ length: z.number().nullable(), window: z.number(), percent: z.number().nullable(), usable: z.number().nullable(), point: z.number().nullable() }).nullable(),
    },
    contextDetail: {
      scope: 'session',
      schema: z
        .object({
          categories: z.array(z.object({ id: z.string().nullable(), name: z.string(), tokens: z.number(), kind: z.enum(['used', 'free', 'buffer', 'deferred']) })),
          totalTokens: z.number(),
          maxTokens: z.number(),
          rawMaxTokens: z.number(),
          memoryFiles: z.array(z.object({ path: z.string(), tokens: z.number() })),
          mcpTools: z.array(z.object({ name: z.string(), serverName: z.string(), tokens: z.number() })),
          skills: z.array(z.object({ name: z.string(), tokens: z.number() })),
          agents: z.array(z.object({ name: z.string(), tokens: z.number() })),
        })
        .nullable(),
    },
    environment: {
      scope: 'session',
      schema: z
        .object({
          pc: z.string(),
          project: z.object({ name: z.string(), path: z.string() }).nullable(),
          folder: z.string().nullable(),
          extraFolders: z.array(z.string()),
          branch: z.string().nullable(),
          worktree: z.string().nullable(),
          engine: z.string().nullable(),
        })
        .nullable(),
    },
    outputs: {
      scope: 'session',
      schema: z.array(z.object({ path: z.string(), name: z.string(), folder: z.string(), exists: z.boolean() })),
    },
  },
  actions: {
    reconnect: { input: z.object({ sessionId: z.string(), name: z.string() }), output: z.object({}) },
    toggle: { input: z.object({ sessionId: z.string(), name: z.string(), enabled: z.boolean() }), output: z.object({}) },
    stop: { input: z.object({ sessionId: z.string(), taskId: z.string() }), output: z.object({}) },
    output: { input: z.object({ sessionId: z.string(), taskId: z.string() }), output: z.object({ text: z.string() }), read: true },
  },
});
