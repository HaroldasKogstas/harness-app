import { randomBytes, randomUUID } from 'node:crypto';
import fs from 'node:fs';
import type http from 'node:http';
import type { GitOperationStart, GitPrompt, Repos } from '@harness/extension-api';

export type GitHelperKind = 'askpass' | 'editor' | 'sequence';

export type GitHelper = Pick<Repos, 'prompts' | 'subscribePrompts' | 'answer'> & {
  env(operation: string, automatic: boolean, plan?: GitOperationStart['plan']): Record<string, string>;
  end(operation: string): void;
  serve(req: http.IncomingMessage, res: http.ServerResponse, port: number): void;
};

export type GitHelperOptions = { exe: string; port: () => number };

type Run = { operation: string; automatic: boolean; todo: string | undefined; messages: string[]; bySha: Readonly<Record<string, string>>; doneFile: string | undefined; keep: boolean };

type Reply = { code: number; text: string };

type Open = { prompt: GitPrompt; reply(answer: Reply): void };

const kinds: ReadonlySet<string> = new Set<GitHelperKind>(['askpass', 'editor', 'sequence']);

const bodyMost = 8 * 1024 * 1024;

const plainQuestion = /username|\(yes\/no/i;

const slash = (file: string): string => file.replaceAll('\\', '/');

export const isSecret = (text: string): boolean => !plainQuestion.test(text);

export function plannedMessage(done: string, bySha: Readonly<Record<string, string>>): string | null {
  const last = done
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line !== '' && !line.startsWith('#'))
    .at(-1);
  const id = last?.split(/\s+/)[1] ?? '';
  if (id.length < 4) return null;
  const found = Object.entries(bySha).find(([sha]) => sha.startsWith(id) || id.startsWith(sha));
  return found?.[1] ?? null;
}

function readDone(file: string | undefined): string {
  if (file === undefined) return '';
  try {
    return fs.readFileSync(file, 'utf8');
  } catch {
    return '';
  }
}

const canceled: Reply = { code: 1, text: 'You canceled the question of git in the Harness.\n' };

const automaticReply: Reply = { code: 1, text: 'git asked a question in an automatic operation. The Harness does not answer it, so the operation stops.\n' };

export function createGitHelper(options: GitHelperOptions | null = null): GitHelper {
  const exe = options !== null && fs.existsSync(options.exe) ? options.exe : null;
  const runs = new Map<string, Run>();
  const open = new Map<string, Open>();
  const listeners = new Set<(prompts: readonly GitPrompt[]) => void>();

  const prompts = (): GitPrompt[] => [...open.values()].map((item) => item.prompt);
  const emit = (): void => {
    const current = prompts();
    for (const listener of listeners) listener(current);
  };
  const close = (id: string, reply: Reply): void => {
    const item = open.get(id);
    if (item === undefined) return;
    open.delete(id);
    item.reply(reply);
    emit();
  };

  const ask = (run: Run, kind: GitPrompt['kind'], text: string, gone: Promise<void>): Promise<Reply> => {
    if (run.automatic) return Promise.resolve(automaticReply);
    const prompt: GitPrompt = { id: randomUUID(), operation: run.operation, kind, text, secret: kind === 'askpass' && isSecret(text) };
    return new Promise((resolve) => {
      open.set(prompt.id, { prompt, reply: resolve });
      emit();
      void gone.then(() => close(prompt.id, canceled));
    });
  };

  const decide = (run: Run, kind: GitHelperKind, text: string, gone: Promise<void>): Promise<Reply> => {
    if (kind === 'sequence' && run.todo !== undefined) return Promise.resolve({ code: 0, text: run.todo });
    if (kind === 'editor' && run.messages.length > 0) return Promise.resolve({ code: 0, text: run.messages.shift() ?? '' });
    if (kind === 'editor') {
      const planned = plannedMessage(readDone(run.doneFile), run.bySha);
      if (planned !== null) return Promise.resolve({ code: 0, text: planned });
      if (run.keep) return Promise.resolve({ code: 0, text });
    }
    return ask(run, kind === 'askpass' ? 'askpass' : 'editor', text, gone);
  };

  return {
    env(operation, automatic, plan): Record<string, string> {
      if (exe === null || options === null) return {};
      const token = randomBytes(32).toString('hex');
      runs.set(token, { operation, automatic, todo: plan?.todo, messages: [...(plan?.messages ?? [])], bySha: plan?.bySha ?? {}, doneFile: plan?.doneFile, keep: plan?.keep === true });
      return {
        GIT_ASKPASS: exe,
        SSH_ASKPASS: exe,
        GIT_EDITOR: `"${slash(exe)}" --editor`,
        GIT_SEQUENCE_EDITOR: `"${slash(exe)}" --sequence`,
        HARNESS_GIT_HELPER_URL: `http://127.0.0.1:${options.port()}/git-helper`,
        HARNESS_GIT_HELPER_TOKEN: token,
      };
    },
    end(operation) {
      for (const [token, run] of runs) if (run.operation === operation) runs.delete(token);
      for (const [id, item] of open) if (item.prompt.operation === operation) close(id, canceled);
    },
    serve(req, res, port) {
      const refuse = (code: number): void => {
        req.resume();
        res.writeHead(code, { 'Cache-Control': 'no-store' }).end();
      };
      const header = (name: string): string => {
        const value = req.headers[name];
        return typeof value === 'string' ? value : '';
      };
      const run = runs.get(header('x-harness-helper-token'));
      const kind = header('x-harness-helper-kind');
      if (req.headers.host !== `127.0.0.1:${port}` || req.headers.origin !== undefined || run === undefined || !kinds.has(kind)) return refuse(403);
      const parts: Buffer[] = [];
      let size = 0;
      let ended = false;
      let markGone: () => void = () => {};
      const gone = new Promise<void>((resolve) => (markGone = resolve));
      res.on('close', () => {
        ended = true;
        markGone();
      });
      req.on('data', (part: Buffer) => {
        size += part.length;
        if (size <= bodyMost) parts.push(part);
      });
      req.on('end', () => {
        if (size > bodyMost) return refuse(413);
        void decide(run, kind as GitHelperKind, Buffer.concat(parts).toString('utf8'), gone).then((reply) => {
          if (ended) return;
          res.writeHead(200, { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-store', 'X-Harness-Exit': String(reply.code) }).end(reply.text);
        });
      });
    },
    prompts,
    subscribePrompts(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    async answer(id, answer) {
      close(id, 'cancel' in answer ? canceled : { code: 0, text: answer.text });
    },
  };
}
