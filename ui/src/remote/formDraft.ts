import { draftText, emptyDraft, type Draft, type DraftPart, type FilePart } from '@harness/protocol/draft';
import { frameFileLimit, type FrameDraft, type FrameFile, type FrameMessage, type HostMessage, type LeftFile } from '@harness/protocol/remote-frame';

type Attached = { part: FilePart | null; error: string | null };

type DraftMessage<Type extends string, Message> = Extract<Message, { type: Type }>;

export type FormToHost = DraftMessage<'harness-remote-draft' | 'harness-remote-file', FrameMessage>;

export type FormToFrame = DraftMessage<'harness-host-draft' | 'harness-host-file' | 'harness-host-kept' | 'harness-host-typed', HostMessage>;

const blankDraft = (draft: Draft | null): boolean => draft === null || (draftText(draft.parts).trim() === '' && !draft.parts.some((part) => part.kind === 'file'));

const isFile = (part: DraftPart): part is FilePart => part.kind === 'file';

export function typedInto(draft: Draft, typed: string): Draft {
  let at = 0;
  const text = (value: string): DraftPart => ({ kind: 'text', text: value });
  for (const [index, part] of draft.parts.entries()) {
    const length = part.kind === 'text' ? part.text.length : 1;
    const inside = draft.cursor - at;
    if (part.kind === 'text' ? inside <= length : inside <= 0) {
      const put = part.kind === 'text' ? [text(part.text.slice(0, inside) + typed + part.text.slice(inside))] : [text(typed), part];
      return { parts: draft.parts.toSpliced(index, 1, ...put), cursor: draft.cursor + typed.length };
    }
    at += length;
  }
  return { parts: [...draft.parts, text(typed)], cursor: at + typed.length };
}

const burstMs = 1000;

type TypedText = Pick<DraftMessage<'harness-host-typed', HostMessage>, 'text' | 'rest'>;

export function typedTaker(now = () => performance.now()): (draft: Draft, message: TypedText) => Draft {
  let end: number | null = null;
  let last = 0;
  return (draft, { text, rest }) => {
    const follows = now() - last < burstMs;
    last = now();
    const at = rest === true && end !== null && follows ? Math.min(end, draft.cursor) : draft.cursor;
    const put = typedInto({ ...draft, cursor: at }, text);
    end = put.cursor;
    return { ...put, cursor: put.cursor + draft.cursor - at };
  };
}

const newKey = (): string => crypto.randomUUID().replaceAll('-', '');

const signOf = (file: Pick<FilePart, 'name' | 'size'>): string => `${file.size}:${file.name}`;

const printOf = (draft: { parts: ReadonlyArray<DraftPart | FrameFile> }): string =>
  JSON.stringify([
    draft.parts.flatMap((part): unknown[] => (part.kind === 'text' ? (part.text === '' ? [] : [part.text]) : part.kind === 'paste' ? [[part.id, part.text]] : [])),
    draft.parts.flatMap((part) => (part.kind === 'file' ? [signOf(part)] : [])).sort(),
  ]);

const queueOf = () => {
  let turn: Promise<unknown> = Promise.resolve();
  return <T>(work: () => Promise<T> | T): Promise<T> => {
    const done = turn.then(work);
    turn = done.catch(() => {});
    return done;
  };
};

const tooLarge = 'it is larger than 20 MB';

type Kept = { base: string | null; pending: string[] };

const noneKept: Kept = { base: null, pending: [] };

function readKept(text: string | null): Kept {
  try {
    const value: unknown = JSON.parse(text ?? 'null');
    if (typeof value !== 'object' || value === null || !('base' in value) || !('pending' in value) || !Array.isArray(value.pending)) return noneKept;
    return { base: typeof value.base === 'string' ? value.base : null, pending: value.pending.filter((item) => typeof item === 'string') };
  } catch {
    return noneKept;
  }
}

export type FormFrame = { take(message: FormToFrame): void; ready(): void; edited(): void; sent(draft: Draft): void; settled(): Promise<void>; waiting(): number; active(): boolean };

export function createFormFrame(options: { current(): Draft | null; set(draft: Draft): void; append(files: FilePart[]): void; attach(file: { name: string; mime: string; data: ArrayBuffer }): Promise<Attached>; read(file: FilePart): Promise<ArrayBuffer | null>; send(message: FormToHost): void; changed(): void; store: { get(): string | null; set(text: string): void } }): FormFrame {
  const inTurn = queueOf();
  const keys = new Map<string, string>();
  const pending = new Map<string, FrameFile>();
  const early = new Map<string, ArrayBuffer | null>();
  const done = new Map<string, { part: FilePart | null; why: string | null }>();
  const prints = new Map<number, string>();
  const refused: FrameFile[] = [];
  const stays = new Map<string, LeftFile>();
  let failed: LeftFile[] = [];
  let host: FrameDraft | null = null;
  let active = false;
  const typedOf = typedTaker();
  let sent = false;
  let count = 0;
  let base = readKept(options.store.get()).base;
  const keepNow = (): void => options.store.set(JSON.stringify({ base, pending: [...pending.values()].map(signOf) } satisfies Kept));

  function report(given?: Draft): void {
    if (!active) return;
    void inTurn(async () => {
      const draft = given ?? options.current() ?? emptyDraft;
      if (sent && blankDraft(draft)) return;
      const parts: FrameDraft['parts'] = [];
      const here: LeftFile[] = [];
      for (const part of draft.parts) {
        if (part.kind !== 'file') {
          parts.push(part);
          continue;
        }
        const known = keys.get(part.path);
        const key = known ?? newKey();
        const name = part.name.slice(0, 300) || 'file';
        const mime = part.mime.slice(0, 200);
        if (known === undefined) {
          const data = part.size > frameFileLimit ? null : await options.read(part).catch(() => null);
          keys.set(part.path, key);
          if (data === null || data.byteLength > frameFileLimit) stays.set(key, { key, name, why: part.size > frameFileLimit ? tooLarge : 'it cannot be sent' });
          else options.send({ type: 'harness-remote-file', key, name, mime, data });
        }
        const why = stays.get(key);
        if (why === undefined) parts.push({ kind: 'file', key, name, mime, size: part.size });
        else here.push(why);
      }
      const whole = { parts: [...parts, ...pending.values()], cursor: draft.cursor };
      count += 1;
      prints.set(count, printOf({ parts: [...whole.parts, ...refused] }));
      keepNow();
      options.send({ type: 'harness-remote-draft', at: count, draft: whole, left: [...failed, ...here] });
    });
  }

  function arrived(key: string, data: ArrayBuffer | null): void {
    const file = pending.get(key);
    if (file === undefined) return;
    const end = (part: FilePart | null, why: string | null): void => {
      if (pending.get(key) !== file) return;
      done.set(key, { part, why });
      const added: FilePart[] = [];
      for (const [next, waiting] of pending) {
        const found = done.get(next);
        if (found === undefined) break;
        if (found.part !== null) {
          keys.set(found.part.path, next);
          added.push(found.part);
        } else if (found.why === null) refused.push(waiting);
        else failed.push({ key: next, name: waiting.name, why: found.why });
        pending.delete(next);
        done.delete(next);
      }
      if (added.length > 0) options.append(added);
      options.changed();
      report();
    };
    if (data === null) end(null, null);
    else
      void options.attach({ name: file.name, mime: file.mime, data }).then(
        ({ part, error }) => end(part, (error ?? 'it could not be copied').slice(0, 300)),
        () => end(null, 'it could not be copied'),
      );
  }

  function apply(): void {
    const own = options.current();
    if (host === null || own === null) return;
    const given = host;
    host = null;
    active = true;
    const before = readKept(options.store.get());
    const free = own.parts.filter(isFile);
    const matched: FilePart[] = [];
    const rest = given.parts.flatMap((part) => {
      if (part.kind !== 'file') return [];
      const at = free.findIndex((file) => signOf(file) === signOf(part));
      const found = at < 0 ? undefined : free.splice(at, 1)[0];
      if (found === undefined) return [part];
      keys.set(found.path, part.key);
      matched.push(found);
      return [];
    });
    const givenPrint = printOf(given);
    const givenBlank = given.parts.every((part) => part.kind !== 'file' && part.text.trim() === '');
    const keepsOwn = givenPrint === printOf(own) || (!blankDraft(own) && (givenBlank || givenPrint === before.base));
    if (!keepsOwn) options.set({ parts: [...given.parts.filter((part) => part.kind !== 'file'), ...matched], cursor: given.cursor });
    const waits = keepsOwn ? rest.filter((file) => before.pending.includes(signOf(file))) : rest;
    for (const file of waits) pending.set(file.key, file);
    options.changed();
    report();
    for (const [key, data] of early) arrived(key, data);
    early.clear();
  }

  return {
    take(message) {
      if (message.type === 'harness-host-draft') {
        host = message.draft;
        keys.clear();
        pending.clear();
        early.clear();
        done.clear();
        stays.clear();
        refused.length = 0;
        failed = [];
        sent = false;
        apply();
      } else if (message.type === 'harness-host-typed') {
        const own = options.current();
        if (!active || own === null) return;
        const next = typedOf(own, message);
        if (message.text !== '') options.set(next);
      } else if (message.type === 'harness-host-file') {
        if (host !== null) early.set(message.key, message.data);
        else arrived(message.key, message.data);
      } else {
        const print = prints.get(message.at);
        for (const at of prints.keys()) if (at <= message.at) prints.delete(at);
        if (print === undefined) return;
        base = print;
        keepNow();
      }
    },
    ready: apply,
    edited() {
      if (!active) return;
      if (!blankDraft(options.current())) sent = false;
      report();
    },
    sent(draft) {
      report(draft);
      sent = true;
    },
    settled: () => inTurn(() => {}),
    waiting: () => pending.size,
    active: () => active,
  };
}
