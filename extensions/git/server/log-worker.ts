import { parentPort } from 'node:worker_threads';
import { createLanes, createLogParser, createVisibility, type RawCommit } from './lanes.ts';
import type { z } from '@harness/extension-api';
import type { Found, LogQuestion, LogStart, RefLabel, WorkerIn, WorkerOut } from './log.ts';
import type { LogRow as LogRowSchema } from '../shared.ts';

type LogRow = z.infer<typeof LogRowSchema>;

type Row = RawCommit & { kind: LogRow['kind']; node: number; color: number; edges: number[]; onHead: boolean; ahead: boolean; behind: boolean; folded: number };

type Snapshot = { rows: Row[]; commits: number; index: Map<string, number>; headRow: number | null; labels: Map<string, RefLabel[]>; parser: ReturnType<typeof createLogParser> | null; hidden: Map<string, RawCommit[]>; owners: Map<string, string> };

const keptHidden = 200;

const snapshots = new Map<string, Snapshot>();
const post = (message: WorkerOut): void => parentPort?.postMessage(message);

function begin(start: LogStart): void {
  const rows: Row[] = [];
  const index = new Map<string, number>();
  const labels = new Map(Object.entries(start.labels));
  const hidden = new Map<string, RawCommit[]>();
  const owners = new Map<string, string>();
  const snapshot: Snapshot = { rows, commits: 0, index, headRow: null, labels, parser: null, hidden, owners };
  const lanes = createLanes(start.head);
  const visibility = createVisibility({ head: start.head, tips: start.tips, collapsed: start.collapsed, lost: start.lost });
  const onHead = new Set(start.head === null ? [] : [start.head]);
  const onUpstream = new Set(start.upstream === null ? [] : [start.upstream]);
  const stashes = new Map<string, LogStart['stashes']>();
  for (const stash of start.stashes) stashes.set(stash.base, [...(stashes.get(stash.base) ?? []), stash]);
  const reach = (set: Set<string>, commit: RawCommit): boolean => {
    if (!set.delete(commit.sha)) return false;
    for (const parent of commit.parents) set.add(parent);
    return true;
  };
  const add = (commit: RawCommit, kind: Row['kind'], parents: readonly string[], head: boolean, upstream: boolean): void => {
    const lane = lanes.add(commit.sha, parents);
    if (commit.sha === start.head && kind !== 'stash') snapshot.headRow = rows.length;
    index.set(commit.sha, rows.length);
    rows.push({ ...commit, kind, ...lane, onHead: head, ahead: start.upstream !== null && head && !upstream, behind: upstream && !head, folded: 0 });
  };
  snapshot.parser = createLogParser((commit) => {
    snapshot.commits++;
    const head = reach(onHead, commit);
    const upstream = reach(onUpstream, commit);
    const seen = visibility.see(commit.sha, commit.parents);
    if (!seen.show) {
      if (seen.owner === null) return;
      owners.set(commit.sha, seen.owner);
      const list = hidden.get(seen.owner) ?? [];
      if (list.length < keptHidden) list.push(commit);
      hidden.set(seen.owner, list);
      const at = index.get(seen.owner);
      const merge = at === undefined ? undefined : rows[at];
      if (merge !== undefined) merge.folded++;
      return;
    }
    for (const stash of stashes.get(commit.sha) ?? []) add({ sha: stash.sha, parents: [stash.base], author: stash.author, email: stash.email, time: stash.time, subject: stash.message, body: '' }, 'stash', [stash.base], false, false);
    add(commit, seen.lost ? 'lost' : 'commit', seen.parents, head, upstream);
  });
  snapshots.set(start.id, snapshot);
}

function rowOf(snapshot: Snapshot, row: Row): LogRow {
  return {
    sha: row.sha,
    parents: row.parents,
    author: row.author,
    email: row.email,
    time: row.time,
    subject: row.subject,
    body: row.body !== '',
    refs: snapshot.labels.get(row.sha) ?? [],
    ahead: row.ahead,
    behind: row.behind,
    onHead: row.onHead,
    kind: row.kind,
    node: row.node,
    color: row.color,
    edges: row.edges,
    folded: row.folded,
  };
}

function find(snapshot: Snapshot, sha: string): Found {
  const exact = snapshot.index.get(sha);
  if (exact !== undefined) return { row: exact, merge: null };
  const owner = snapshot.owners.get(sha);
  if (owner !== undefined) return { row: null, merge: owner };
  const prefix = sha.toLowerCase();
  if (prefix.length < 4) return { row: null, merge: null };
  const row = snapshot.rows.findIndex((item) => item.sha.startsWith(prefix));
  if (row !== -1) return { row, merge: null };
  for (const [hidden, merge] of snapshot.owners) if (hidden.startsWith(prefix)) return { row: null, merge };
  return { row: null, merge: null };
}

function search(snapshot: Snapshot, question: Extract<LogQuestion, { type: 'search' }>): { rows: number[]; shas: string[] } {
  const text = question.text.trim().toLowerCase();
  const rows: number[] = [];
  if (text === '') return { rows, shas: [] };
  const hit = (row: Row): boolean => {
    if (question.kind === 'sha') return row.sha.startsWith(text);
    if (question.kind === 'author') return row.author.toLowerCase().includes(text) || row.email.toLowerCase().includes(text);
    return row.subject.toLowerCase().includes(text) || row.body.toLowerCase().includes(text) || (snapshot.labels.get(row.sha) ?? []).some((label) => label.kind !== 'head' && label.kind !== 'stash' && label.name.toLowerCase().includes(text));
  };
  snapshot.rows.forEach((row, index) => {
    if ((question.scope === 'all' || row.onHead) && hit(row)) rows.push(index);
  });
  return { rows, shas: rows.map((index) => snapshot.rows[index]?.sha ?? '') };
}

function mergeRows(snapshot: Snapshot, sha: string): LogRow[] {
  const at = snapshot.index.get(sha);
  const merge = at === undefined ? undefined : snapshot.rows[at];
  if (merge === undefined) return [];
  const lanes = createLanes();
  const commits: RawCommit[] = [merge, ...(snapshot.hidden.get(sha) ?? [])];
  return commits.map((commit, order) => {
    const lane = lanes.add(commit.sha, commit.parents);
    return { sha: commit.sha, parents: commit.parents, author: commit.author, email: commit.email, time: commit.time, subject: commit.subject, body: commit.body !== '', refs: snapshot.labels.get(commit.sha) ?? [], ahead: false, behind: false, onHead: false, kind: 'commit', ...lane, folded: order === 0 ? merge.folded : 0 };
  });
}

function answer(question: LogQuestion): unknown {
  const snapshot = snapshots.get(question.id);
  if (snapshot === undefined) return null;
  if (question.type === 'rows') return snapshot.rows.slice(question.from, question.from + question.count).map((row) => rowOf(snapshot, row));
  if (question.type === 'find') return find(snapshot, question.sha);
  if (question.type === 'places') return question.shas.map((sha) => snapshot.index.get(sha) ?? null);
  if (question.type === 'merge') return mergeRows(snapshot, question.sha);
  return search(snapshot, question);
}

parentPort?.on('message', (message: WorkerIn) => {
  if (message.type === 'start') return begin(message);
  if (message.type === 'drop') return void snapshots.delete(message.id);
  if (message.type === 'text' || message.type === 'end') {
    const snapshot = snapshots.get(message.id);
    if (snapshot?.parser == null) return;
    if (message.type === 'text') snapshot.parser.push(message.text);
    else {
      snapshot.parser.end();
      snapshot.parser = null;
    }
    return post({ type: message.type === 'end' ? 'done' : 'progress', id: message.id, count: snapshot.rows.length, commits: snapshot.commits, headRow: snapshot.headRow });
  }
  post({ type: 'answer', ask: message.ask, value: answer(message) });
});
