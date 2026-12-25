import { z } from 'zod';
import { ProgramRequest } from './programs.ts';
import { UpdateState } from './update.ts';

export const restartParts = ['server', 'window', 'all'] as const;

export type RestartPart = (typeof restartParts)[number];

export const usageRunPrefix = 'usage-';

const PipeMessage = z.discriminatedUnion('__host', [
  z.object({ __host: z.literal('hello'), token: z.string() }),
  z.object({ __host: z.literal('watch') }),
  z.object({ __host: z.literal('server-ready'), port: z.number().int() }),
  z.object({
    __host: z.literal('spawn-engine'),
    session: z.string().regex(/^[\w-]+$/),
    command: z.string().min(1),
    args: z.array(z.string()),
    cwd: z.string().optional(),
    env: z.record(z.string(), z.string()),
    incognito: z.boolean().optional(),
  }),
  z.object({ __host: z.literal('attach-engine'), session: z.string().regex(/^[\w-]+$/) }),
  z.object({ __host: z.literal('list-engines') }),
  z.object({ __host: z.literal('engines'), engines: z.array(z.object({ session: z.string(), pid: z.number().int(), cwd: z.string().nullable(), command: z.array(z.string()).default([]), incognito: z.boolean().optional() })) }),
  z.object({ __host: z.literal('keep-memory'), key: z.string().min(1), data: z.string().nullable() }),
  z.object({ __host: z.literal('read-memory') }),
  z.object({ __host: z.literal('memory'), entries: z.array(z.object({ key: z.string(), data: z.string() })) }),
  z.object({ __host: z.literal('read-engine-lines'), session: z.string().regex(/^[\w-]+$/) }),
  z.object({ __host: z.literal('engine-lines'), lines: z.array(z.string()), last: z.boolean() }),
  z.object({ __host: z.literal('restart'), part: z.enum(restartParts) }),
  z.object({ __host: z.literal('restarting'), part: z.enum(restartParts), asks: z.enum(['window', 'nobody']).optional() }),
  z.object({ __host: z.literal('shutdown-wait'), kind: z.enum(['quit', 'restart']), quiet: z.boolean().default(false) }),
  z.object({ __host: z.literal('no-server'), kind: z.enum(['quit', 'restart']).optional() }),
  z.object({ __host: z.literal('part-crashed'), part: z.enum(['Session host', 'UI page']), detail: z.string() }),
  z.object({ __host: z.literal('full-restart'), cut: z.array(z.string()).optional() }),
  z.object({ __host: z.literal('quit-window') }),
  z.object({ __host: z.literal('part-failed'), part: z.enum(['server']), error: z.string(), log: z.string() }),
  z.object({ __host: z.literal('restart-window') }),
  z.object({ __host: z.literal('apply'), build: z.number().int().positive() }),
  z.object({ __host: z.literal('roll-back') }),
  z.object({ __host: z.literal('update') }),
  z.object({ __host: z.literal('update-check') }),
  z.object({ __host: z.literal('update-state'), state: UpdateState }),
  z.object({ __host: z.literal('status') }),
  z.object({
    __host: z.literal('status-result'),
    current: z.number().int().nullable(),
    lastGood: z.number().int().nullable(),
    parts: z.object({ host: z.literal('running'), server: z.enum(['starting', 'ready', 'failed', 'off']), window: z.enum(['connected', 'none']) }).optional(),
    keptCommands: z.boolean().optional(),
    keptWindows: z.boolean().optional(),
    commandEnv: z.boolean().optional(),
    incognito: z.boolean().optional(),
  }),
  z.object({
    __host: z.literal('applied'),
    ok: z.boolean(),
    build: z.number().int(),
    running: z.number().int(),
    parts: z.array(z.enum(['host', 'server', 'window', 'ui'])),
    error: z.string().nullable(),
    log: z.string(),
  }),
  z.object({ __host: z.literal('reload-window') }),
  z.object({ __host: z.literal('ui-build'), build: z.number().int().positive() }),
  z.object({ __host: z.literal('replace-window') }),
  z.object({ __host: z.literal('ui-ready') }),
  z.object({ __host: z.literal('ui-failed'), error: z.string() }),
  z.object({ __host: z.literal('engine-started'), pid: z.number().int() }),
  z.object({ __host: z.literal('engine-refused'), reason: z.string() }),
  z.object({ __host: z.literal('engine-exit'), code: z.number().int().nullable(), signal: z.string().nullable() }),
  z.object({
    __host: z.literal('spawn-terminal'),
    terminal: z.string().regex(/^[\w-]+$/),
    session: z.string(),
    command: z.string().min(1),
    args: z.array(z.string()),
    cwd: z.string(),
    cols: z.number().int().positive(),
    rows: z.number().int().positive(),
    env: z.record(z.string(), z.string()),
    kept: z.string().optional(),
    commandLine: z.string().optional(),
  }),
  z.object({ __host: z.literal('attach-terminal'), terminal: z.string().regex(/^[\w-]+$/) }),
  z.object({ __host: z.literal('terminal-started'), pid: z.number().int() }),
  z.object({ __host: z.literal('terminal-refused'), reason: z.string() }),
  z.object({ __host: z.literal('terminal-output'), data: z.string() }),
  z.object({ __host: z.literal('terminal-input'), data: z.string() }),
  z.object({ __host: z.literal('terminal-resize'), cols: z.number().int().positive(), rows: z.number().int().positive() }),
  z.object({ __host: z.literal('terminal-exit'), code: z.number().int() }),
  z.object({ __host: z.literal('list-terminals') }),
  z.object({ __host: z.literal('terminal-sleep') }),
  z.object({ __host: z.literal('terminal-owner'), session: z.string().min(1) }),
  z.object({ __host: z.literal('terminal-pause') }),
  z.object({ __host: z.literal('terminal-resume') }),
  z.object({ __host: z.literal('terminals'), terminals: z.array(z.object({ terminal: z.string(), session: z.string(), pid: z.number().int(), busy: z.boolean(), busyUnknown: z.literal(true).optional(), code: z.number().int().nullable(), command: z.string().optional() })) }),
  z.object({ __host: z.literal('end-stdin') }),
  z.object({ __host: z.literal('spawn-command'), id: z.string().regex(/^[\w-]+$/), session: z.string().regex(/^[\w-]+$/), label: z.string(), command: z.string().min(1), args: z.array(z.string()), cwd: z.string(), keep: z.boolean().optional(), verbatim: z.boolean().optional(), env: z.record(z.string(), z.string()).optional() }),
  z.object({ __host: z.literal('attach-command'), id: z.string().regex(/^[\w-]+$/) }),
  z.object({ __host: z.literal('command-started'), pid: z.number().int() }),
  z.object({ __host: z.literal('command-output'), stream: z.enum(['stdout', 'stderr']), text: z.string() }),
  z.object({ __host: z.literal('command-exit'), code: z.number().int().nullable(), signal: z.string().nullable() }),
  z.object({ __host: z.literal('command-refused'), reason: z.string() }),
  z.object({ __host: z.literal('list-commands'), env: z.boolean().optional() }),
  z.object({ __host: z.literal('commands'), commands: z.array(z.object({ id: z.string(), session: z.string(), label: z.string(), cwd: z.string(), pid: z.number().int(), startedAt: z.number(), exited: z.boolean() })) }),
  z.object({ __host: z.literal('kill'), cut: z.boolean().optional() }),
  z.object({ __host: z.literal('quit'), cut: z.array(z.string()).optional() }),
  ProgramRequest.extend({ __host: z.literal('start-program') }),
  z.object({ __host: z.literal('program-result'), error: z.string().nullable() }),
]);

export type PipeMessage = z.infer<typeof PipeMessage>;

export function hostLine(message: PipeMessage): string {
  return `${JSON.stringify(message)}\n`;
}

export function isHostLine(line: string): boolean {
  return line.startsWith('{"__host":');
}

export function parseHostLine(line: string): PipeMessage | null {
  if (!isHostLine(line)) return null;
  try {
    const parsed = PipeMessage.safeParse(JSON.parse(line));
    return parsed.success ? parsed.data : null;
  } catch {
    return null;
  }
}
