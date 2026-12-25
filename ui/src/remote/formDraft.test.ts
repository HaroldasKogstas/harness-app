import { expect, test } from 'vitest';
import { draftText, type Draft, type FilePart } from '@harness/protocol/draft';
import { FrameMessage, HostMessage, type LeftFile } from '@harness/protocol/remote-frame';
import { createFormFrame, typedInto, typedTaker, type FormFrame, type FormToFrame, type FormToHost } from './formDraft.ts';

const text = (value: string, files: FilePart[] = []): Draft => ({ parts: [...(value === '' ? [] : [{ kind: 'text' as const, text: value }]), ...files], cursor: value.length });

const bytes = (value: string): ArrayBuffer => new TextEncoder().encode(value).buffer as ArrayBuffer;

const tick = (ms = 0): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms));

type Disk = Map<string, ArrayBuffer>;

function pcOf(name: string) {
  const disk: Disk = new Map();
  const state = { draft: text('') as Draft | null, slow: 0, slowName: '', refuses: false, refusedName: '' };
  let count = 0;
  return {
    state,
    file(fileName: string, data: string, size = data.length): FilePart {
      const path = `C:\\${name}\\${(count += 1)}-${fileName}`;
      if (size === data.length) disk.set(path, bytes(data));
      return { kind: 'file', text: '', name: fileName, path, size, mime: 'image/png' };
    },
    attach: async (file: { name: string; mime: string; data: ArrayBuffer }) => {
      await tick(state.slowName === file.name ? 20 : state.slow);
      if (state.refuses || state.refusedName === file.name) return { part: null, error: 'the disk is full' };
      const path = `C:\\${name}\\${(count += 1)}-${file.name}`;
      disk.set(path, file.data);
      return { part: { kind: 'file' as const, text: '' as const, name: file.name, path, size: file.data.byteLength, mime: file.mime }, error: null };
    },
    read: async (file: FilePart) => disk.get(file.path) ?? null,
    shown: () => ({ text: draftText(state.draft?.parts ?? []), files: (state.draft?.parts ?? []).flatMap((part) => (part.kind === 'file' ? [`${part.name}=${disk.has(part.path) ? new TextDecoder().decode(disk.get(part.path)) : '?'}`] : [])) }),
  };
}

type Pc = ReturnType<typeof pcOf>;

function olderHost(here: Pc, send: (message: FormToFrame) => void) {
  const files = new Map<string, FilePart>();
  const coming = new Map<string, Promise<FilePart | null>>();
  let turn = Promise.resolve();
  let left: LeftFile[] = [];
  return {
    left: () => left,
    async open(): Promise<void> {
      files.clear();
      const draft = here.state.draft ?? text('');
      const list = draft.parts.filter((part) => part.kind === 'file').map((part, index) => [`key${index}${'0'.repeat(20)}`, part] as const);
      for (const [key, part] of list) files.set(key, part);
      send({ type: 'harness-host-draft', draft: { parts: [...draft.parts.filter((part) => part.kind !== 'file'), ...list.map(([key, { name, mime, size }]) => ({ kind: 'file' as const, key, name, mime, size }))], cursor: draft.cursor } });
      for (const [key, part] of list) send({ type: 'harness-host-file', key, data: await here.read(part) });
    },
    take(message: FormToHost): void {
      if (message.type === 'harness-remote-file') return void coming.set(message.key, here.attach(message).then(({ part }) => part));
      turn = turn.then(async () => {
        const parts: Draft['parts'] = [];
        for (const part of message.draft.parts) {
          const found = part.kind === 'file' ? (files.get(part.key) ?? (await coming.get(part.key)) ?? null) : part;
          if (part.kind === 'file' && found?.kind === 'file') files.set(part.key, found);
          if (found !== null) parts.push(found);
        }
        left = message.left;
        here.state.draft = { parts, cursor: message.draft.cursor };
        send({ type: 'harness-host-kept', at: message.at });
      });
    },
  };
}

function pair(here = pcOf('here'), there = pcOf('there'), kept = { text: null as string | null }) {
  let frame: FormFrame;
  const line = { open: true };
  const toHost = (message: FormToHost): void => {
    const parsed = FrameMessage.parse(structuredClone(message)) as FormToHost;
    setTimeout(() => line.open && host.take(parsed));
  };
  const toFrame = (message: FormToFrame): void => {
    const parsed = HostMessage.parse(structuredClone(message)) as FormToFrame;
    setTimeout(() => line.open && frame.take(parsed));
  };
  const host = olderHost(here, toFrame);
  const edit = (draft: Draft): void => {
    there.state.draft = draft;
    frame.edited();
  };
  frame = createFormFrame({ current: () => there.state.draft, set: edit, append: (files) => edit({ parts: [...(there.state.draft?.parts ?? []), ...files], cursor: there.state.draft?.cursor ?? 0 }), attach: there.attach, read: there.read, send: toHost, changed: () => {}, store: { get: () => kept.text, set: (value) => (kept.text = value) } });
  return { here, there, kept, host, frame, line, edit };
}

test('text that was typed while the page loaded goes to the caret, also next to a chip and with no text', () => {
  const file = { kind: 'file' as const, text: '' as const, name: 'a.png', path: 'C:\\work\\a.png', size: 1, mime: 'image/png' };
  const paste = { kind: 'paste' as const, id: 1, text: 'long' };
  expect(typedInto({ parts: [], cursor: 0 }, 'now')).toEqual({ parts: [{ kind: 'text', text: 'now' }], cursor: 3 });
  expect(typedInto({ parts: [{ kind: 'text', text: 'Fix map' }, file], cursor: 4 }, 'the ')).toEqual({ parts: [{ kind: 'text', text: 'Fix the map' }, file], cursor: 8 });
  expect(typedInto({ parts: [{ kind: 'text', text: 'Fix' }, paste, { kind: 'text', text: 'end' }], cursor: 4 }, ' ')).toEqual({ parts: [{ kind: 'text', text: 'Fix' }, paste, { kind: 'text', text: ' end' }], cursor: 5 });
  expect(typedInto({ parts: [paste, paste], cursor: 1 }, 'x')).toEqual({ parts: [paste, { kind: 'text', text: 'x' }, paste], cursor: 2 });
  expect(typedInto({ parts: [file], cursor: 9 }, 'x')).toEqual({ parts: [file, { kind: 'text', text: 'x' }], cursor: 2 });
});

test('the letters that come after the keyboard went to the Prompt box go before the letters that you already typed there', () => {
  const text = (value: string, cursor = value.length): Draft => ({ parts: [{ kind: 'text', text: value }], cursor });
  const take = typedTaker();
  expect(take(text(''), { text: 'Fix the j', rest: false })).toEqual(text('Fix the j'));
  expect(take(text('Fix the jmp'), { text: 'u', rest: true })).toEqual(text('Fix the jump'));
  expect(take(text('Fix'), { text: 'x', rest: true })).toEqual(text('Fixx'));
  expect(take(text('Fix map', 4), { text: 'the ', rest: false })).toEqual(text('Fix the map', 8));
});

test('a letter that comes a while after the first ones goes to the caret of the Prompt box', () => {
  const text = (value: string, cursor = value.length): Draft => ({ parts: [{ kind: 'text', text: value }], cursor });
  let now = 5000;
  const take = typedTaker(() => now);
  expect(take(text(''), { text: '', rest: true })).toEqual(text(''));
  now += 3000;
  expect(take(text('one '), { text: 't', rest: true })).toEqual(text('one t'));
});

const settle = (): Promise<void> => tick(40);

test('the text and the files go to the other PC and come back with their changes', async () => {
  const run = pair();
  run.here.state.draft = text('Look at this', [run.here.file('one.png', 'ONE'), run.here.file('two.png', 'TWO')]);
  await run.host.open();
  await settle();
  expect(run.there.shown()).toEqual({ text: 'Look at this', files: ['one.png=ONE', 'two.png=TWO'] });
  const [, second] = run.there.state.draft?.parts.filter((part) => part.kind === 'file') ?? [];
  run.edit(text('Look at this again', [second as FilePart, run.there.file('three.png', 'THREE')]));
  await settle();
  expect(run.here.shown()).toEqual({ text: 'Look at this again', files: ['two.png=TWO', 'three.png=THREE'] });
});

test('files that are still on the way count in each report, so typed text never drops them here', async () => {
  const run = pair();
  run.there.state.slow = 30;
  run.here.state.draft = text('Fix', [run.here.file('one.png', 'ONE')]);
  await run.host.open();
  await tick(10);
  expect(run.frame.waiting()).toBe(1);
  run.edit(text('Fix the build'));
  await tick(10);
  expect(run.here.shown()).toEqual({ text: 'Fix the build', files: ['one.png=ONE'] });
  await tick(60);
  expect(run.there.shown()).toEqual({ text: 'Fix the build', files: ['one.png=ONE'] });
  expect(run.frame.waiting()).toBe(0);
});

test('the files keep their order when the first one takes longer, and when one of them cannot be saved there', async () => {
  const run = pair();
  run.there.state.slowName = 'one.png';
  run.there.state.refusedName = 'two.png';
  run.here.state.draft = text('Compare 1 and 3', [run.here.file('one.png', 'ONE'), run.here.file('two.png', 'TWO'), run.here.file('three.png', 'THREE')]);
  await run.host.open();
  await tick(80);
  expect(run.there.shown().files).toEqual(['one.png=ONE', 'three.png=THREE']);
  expect(run.host.left()).toMatchObject([{ name: 'two.png', why: 'the disk is full' }]);
});

test('Send empties the box there, but the text stays here until the Session is open', async () => {
  const run = pair();
  run.here.state.draft = text('Fix the build');
  await run.host.open();
  await settle();
  run.frame.sent(text('Fix the build now'));
  run.edit(text(''));
  await settle();
  expect(run.here.shown().text).toBe('Fix the build now');
});

test('a Prompt that the other PC gives back can change again, and a box that the user empties there is empty here too', async () => {
  const run = pair();
  run.here.state.draft = text('Fix the build');
  await run.host.open();
  await settle();
  run.frame.sent(text('Fix the build'));
  run.edit(text(''));
  run.edit(text('Fix the build'));
  run.edit(text(''));
  await settle();
  expect(run.here.shown().text).toBe('');
});

test('a frame that loads again keeps what the user typed there when the last report did not arrive', async () => {
  const first = pair();
  first.here.state.draft = text('Fix', [first.here.file('one.png', 'ONE')]);
  await first.host.open();
  await settle();
  first.line.open = false;
  const file = first.there.state.draft?.parts.find((part) => part.kind === 'file') as FilePart;
  first.edit(text('Fix the build', [file, first.there.file('two.png', 'TWO')]));
  await settle();
  expect(first.here.shown().text).toBe('Fix');
  const second = pair(first.here, first.there, first.kept);
  await second.host.open();
  await settle();
  expect(second.there.shown()).toEqual({ text: 'Fix the build', files: ['one.png=ONE', 'two.png=TWO'] });
  expect(second.here.shown()).toEqual({ text: 'Fix the build', files: ['one.png=ONE', 'two.png=TWO'] });
});

test('a frame that loads again gets the file that was on the way, and the text that changed here wins', async () => {
  const first = pair();
  first.there.state.slow = 60_000;
  first.here.state.draft = text('Fix', [first.here.file('one.png', 'ONE')]);
  await first.host.open();
  await tick(20);
  first.edit(text('Fix it'));
  await tick(20);
  expect(first.here.shown().text).toBe('Fix it');
  first.there.state.slow = 0;
  first.line.open = false;
  const second = pair(first.here, first.there, first.kept);
  await second.host.open();
  await settle();
  expect(second.there.shown()).toEqual({ text: 'Fix it', files: ['one.png=ONE'] });
  second.line.open = false;
  second.here.state.draft = text('Changed here');
  const third = pair(first.here, first.there, first.kept);
  await third.host.open();
  await settle();
  expect(third.there.shown()).toEqual({ text: 'Changed here', files: [] });
});
