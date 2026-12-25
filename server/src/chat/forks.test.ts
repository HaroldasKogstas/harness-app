import { expect, test } from 'vitest';
import type { ListedSession, SessionModel } from '@harness/extension-api';
import type { ChatRow } from '@harness/protocol/chat';
import { withForkMarks } from './forks.ts';

const listed = (sessionId: string, name: string | null, link: ListedSession['link']): ListedSession =>
  ({ sessionId, name, link, file: `${sessionId}.jsonl`, project: null, folder: null, worktree: null, origin: 'cli', device: null, created: null, lastActivity: null, length: 1 }) as ListedSession;

const rows: ChatRow[] = [
  { kind: 'prompt', id: 'p1', text: 'One', time: null, pastes: [] },
  { kind: 'prompt', id: 'p2', text: 'Two', time: null, pastes: [] },
];
const targets = new Map([
  ['p1', { row: 'p1', open: false }],
  ['r1', { row: 'p1', open: false }],
  ['p2', { row: 'p2', open: false }],
]);
const model = { lines: [{ uuid: 'r1', timestamp: '2026-10-14T09:00:05.000Z' }] } as unknown as SessionModel;

test('a Fork shows "Forked from" after the row of its fork point, and the source shows its Forks there, grouped by fork point', () => {
  const source = listed('src', 'Motor fix', null);
  const forkA = listed('fork-a', null, { kind: 'fork', source: 'src', forkPoint: 'r1' });
  const forkB = listed('fork-b', 'Second try', { kind: 'fork', source: 'src', forkPoint: 'r1' });
  const app = listed('fork-c', 'App fork', { kind: 'fork', source: 'src', forkPoint: 'gone' });
  const all = [source, forkA, forkB, app];

  expect(withForkMarks(rows, targets, model, forkA, all).map((row) => row.id)).toEqual(['p1', 'fork-mark', 'p2']);
  expect(withForkMarks(rows, targets, model, forkA, all)[1]).toEqual({ kind: 'fork-mark', id: 'fork-mark', source: 'src', name: 'Motor fix', time: '2026-10-14T09:00:05.000Z', at: 'r1' });

  const marked = withForkMarks(rows, targets, model, source, all);
  expect(marked.map((row) => row.id)).toEqual(['p1', 'forks-p1', 'p2', 'forks-end']);
  expect(marked[1]).toEqual({ kind: 'forks', id: 'forks-p1', forks: [{ sessionId: 'fork-a', name: 'fork-a' }, { sessionId: 'fork-b', name: 'Second try' }] });
});

test('the marks stand at the fork point also when the copied lines have new IDs and the fork point is a line that the chat does not show', () => {
  const source = listed('src', 'Motor fix', null);
  const fork = listed('fork-a', 'Second try', { kind: 'fork', source: 'src', forkPoint: 'hidden' });
  const sourceModel = { lines: [{ uuid: 'p1', parent: null }, { uuid: 'r1', parent: 'p1' }, { uuid: 'hidden', parent: 'r1' }, { uuid: 'p2', parent: 'hidden' }] } as unknown as SessionModel;
  expect(withForkMarks(rows, targets, sourceModel, source, [source, fork]).map((row) => row.id)).toEqual(['p1', 'forks-p1', 'p2']);

  const from = (messageUuid: string): object => ({ forkedFrom: { sessionId: 'src', messageUuid } });
  const forkModel = {
    lines: [
      { uuid: 'c1', parent: null, ...from('p1') },
      { uuid: 'c2', parent: 'c1', ...from('r1') },
      { uuid: 'c3', parent: 'c2', timestamp: '2026-10-14T09:30:00.000Z', ...from('hidden') },
      { uuid: 'own', parent: 'c3' },
    ],
  } as unknown as SessionModel;
  const forkRows: ChatRow[] = [
    { kind: 'prompt', id: 'c1', text: 'One', time: null, pastes: [], copied: true },
    { kind: 'prompt', id: 'own', text: 'Another way', time: null, pastes: [] },
  ];
  const forkTargets = new Map(['c1', 'c2', 'own'].map((uuid) => [uuid, { row: uuid === 'own' ? 'own' : 'c1', open: false }]));
  const marked = withForkMarks(forkRows, forkTargets, forkModel, fork, [source, fork]);
  expect(marked.map((row) => row.id)).toEqual(['c1', 'fork-mark', 'own']);
  expect(marked[1]).toEqual({ kind: 'fork-mark', id: 'fork-mark', source: 'src', name: 'Motor fix', time: '2026-10-14T09:30:00.000Z', at: 'r1' });
});
