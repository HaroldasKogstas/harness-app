import { randomUUID } from 'node:crypto';
import type { DatabaseSync } from 'node:sqlite';
import { settingsOwner, type DialogKind } from '@harness/protocol/terminals';
import { callEach } from './listeners.ts';
import type { DialogChange } from './session.ts';
import { signInLink } from './sign-in.ts';
import type { Size, Terminals } from './terminals.ts';

export type DialogPlace = { sessionId: string | null; server?: string; panel?: boolean };

export type SignInEvent = { type: 'show'; id: string } | { type: 'end'; ok: boolean };

export type Dialogs = { run(kind: DialogKind, place: DialogPlace, size?: Size): string; subscribe(listener: (event: SignInEvent) => void): () => void };

export type DialogOptions = {
  db: DatabaseSync;
  cli: { command: string; args: string[] };
  home: string;
  folderOf(sessionId: string): string;
  terminals: Pick<Terminals, 'run' | 'setOpen' | 'subscribe' | 'link' | 'move'>;
  engines: { get(sessionId: string): { afterDialog(change: DialogChange): Promise<void> } | undefined; ids(): string[] };
  onSignIn?(): void;
};

const subcommands: Partial<Record<DialogKind, { args: string[]; name: string }>> = {
  login: { args: ['auth', 'login'], name: 'Sign in' },
  logout: { args: ['auth', 'logout'], name: 'Sign out' },
};

const outputLimit = 64 * 1024;

export function createDialogs(options: DialogOptions): Dialogs {
  const record = options.db.prepare('INSERT INTO dialog_runs (session_id) VALUES (?) ON CONFLICT (session_id) DO NOTHING');
  const changes = new Map<string, { sessionId: string | null; change: DialogChange }>();
  const listeners = new Set<(event: SignInEvent) => void>();
  let signIn: { id: string; output: string; linked: boolean } | null = null;

  options.terminals.subscribe((event) => {
    if (event.type === 'output' && signIn?.id === event.id && !signIn.linked) {
      signIn.output = `${signIn.output}${event.data}`.slice(-outputLimit);
      const link = signInLink(signIn.output);
      if (link !== null) {
        signIn.linked = true;
        options.terminals.link(event.id, link);
      }
    }
    if (event.type !== 'ended') return;
    if (signIn?.id === event.id) {
      signIn = null;
      callEach(listeners, [{ type: 'end', ok: event.code === 0 }]);
    }
    const done = changes.get(event.id);
    if (done === undefined) return;
    changes.delete(event.id);
    if (done.change.kind === 'login') options.onSignIn?.();
    const sessions = done.change.kind === 'login' ? options.engines.ids() : done.sessionId === null ? [] : [done.sessionId];
    for (const sessionId of sessions) void options.engines.get(sessionId)?.afterDialog(done.change);
  });

  return {
    run(kind, place, size = { cols: 80, rows: 24 }) {
      const owner = place.sessionId ?? settingsOwner;
      if (kind === 'login' && signIn !== null) {
        options.terminals.move(signIn.id, owner);
        if (place.panel !== false) options.terminals.setOpen(owner, true);
        callEach(listeners, [{ type: 'show', id: signIn.id }]);
        return signIn.id;
      }
      const folder = place.sessionId === null ? options.home : options.folderOf(place.sessionId);
      const sub = kind === 'mcp-login' ? { args: ['mcp', 'login', place.server ?? ''], name: `Sign in to ${place.server ?? 'the server'}` } : subcommands[kind];
      let args: string[];
      let name: string;
      if (sub === undefined) {
        const id = randomUUID();
        record.run(id);
        args = ['--session-id', id, `/${kind}`];
        name = `/${kind}`;
      } else {
        args = sub.args;
        name = sub.name;
      }
      const change: DialogChange = kind === 'login' || kind === 'logout' ? { kind: 'login' } : kind === 'mcp-login' ? { kind: 'mcp', server: place.server ?? '' } : { kind: 'reload' };
      const id = options.terminals.run(owner, { command: options.cli.command, args: [...options.cli.args, ...args], name, folder, env: { DISABLE_AUTOUPDATER: '1' } }, size);
      changes.set(id, { sessionId: place.sessionId, change });
      if (kind === 'login') signIn = { id, output: '', linked: false };
      if (place.panel !== false) options.terminals.setOpen(owner, true);
      return id;
    },
    subscribe(listener) {
      listeners.add(listener);
      return () => void listeners.delete(listener);
    },
  };
}
