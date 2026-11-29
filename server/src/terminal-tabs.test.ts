import { expect, test } from 'vitest';
import type { TerminalView } from '@harness/protocol/terminals';
import { endLooseRuns, shownRuns } from './terminal-tabs.ts';

const pageOf = (owner: string) => ({ id: 'terminal', state: { owner, folder: 'C:/work/motor', project: 'C:/work/motor', command: 'echo hi', shell: 'powershell' } });

const view = (id: string, sessionId: string): TerminalView => ({ id, sessionId, shell: 'powershell', folder: 'C:/work/motor', name: 'Windows PowerShell', code: null, asleep: false });

test('the Terminal of a Terminal Tab ends when no open Tab has its page in front or in its history; other Terminals stay', () => {
  const ended: string[] = [];
  const terminals = { state: () => ({ terminals: [view('a', 'run:1'), view('b', 'run:2'), view('c', 's1'), view('d', 'tab:t1')], open: [], height: null, fill: false }), endOwner: (owner: string) => void ended.push(owner) };
  endLooseRuns([pageOf('run:1'), { id: 'new-session' }], terminals);
  expect(ended).toEqual(['run:2']);
});

test('only the Terminal Tabs in front of their Tab count as shown for the idle rule', () => {
  expect(shownRuns([{ id: 't1', sessionId: null, page: pageOf('run:1') }, { id: 't2', sessionId: 's1', page: null }])).toEqual(['run:1']);
});
