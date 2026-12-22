import fs from 'node:fs';
import type { RepoChange, RepoWatch } from '@harness/extension-api';
import type { GitServer } from '../server.ts';
import type { GitPart } from '../shared.ts';

export type Refresh = GitPart<never, 'refresh' | 'showRepo'> & {
  versionsOf(repo: string): { status: number; refs: number };
  request(repo: string, change?: RepoChange): Promise<boolean>;
  forget(repo: string): void;
  shownIds(): string[];
};

const leaseMs = 45_000;
const forced: RepoChange = { tree: true, index: true, head: true, refs: true, state: true, forced: true };
const refsOnly: RepoChange = { tree: false, index: false, head: false, refs: true, state: false, forced: false };
const statusOnly: RepoChange = { tree: true, index: true, head: true, refs: false, state: true, forced: false };

type Waiting = { change: RepoChange; promise: Promise<boolean> };
type Slot = { tail: Promise<unknown>; waiting: Waiting | null };

const merged = (a: RepoChange, b: RepoChange): RepoChange => ({ tree: a.tree || b.tree, index: a.index || b.index, head: a.head || b.head, refs: a.refs || b.refs, state: a.state || b.state, forced: a.forced || b.forced });

export function createRefresh(git: GitServer): Refresh {
  const slots = new Map<string, Slot>();
  const watches = new Map<string, RepoWatch>();
  const leases = new Map<string, { repo: string | null; at: number }>();
  let shown = new Set<string>();
  let timer: ReturnType<typeof setInterval> | null = null;
  let subscribed = false;

  function request(repo: string, change: RepoChange = forced): Promise<boolean> {
    const slot = slots.get(repo) ?? { tail: Promise.resolve(), waiting: null };
    slots.set(repo, slot);
    if (slot.waiting !== null) {
      slot.waiting.change = merged(slot.waiting.change, change);
      return slot.waiting.promise;
    }
    const waiting: Waiting = { change, promise: Promise.resolve(false) };
    waiting.promise = slot.tail.then(() => {
      slot.waiting = null;
      return git.state.read(repo, waiting.change);
    });
    slot.waiting = waiting;
    slot.tail = waiting.promise.catch(() => false);
    return waiting.promise;
  }

  function watchOf(repo: string): RepoWatch | null {
    const existing = watches.get(repo);
    if (existing !== undefined) return existing;
    const folder = git.repos.pathOf(repo);
    if (folder === null || !fs.existsSync(folder)) return null;
    try {
      const watch = git.api.core.repos.watch(folder, async (change) => ({ changed: await request(repo, change) }));
      watches.set(repo, watch);
      return watch;
    } catch {
      return null;
    }
  }

  const seconds = (): number => {
    const value = git.api.settings.get('statusRefreshSeconds');
    return typeof value === 'number' && value > 0 ? value : 60;
  };

  function readOthers(): void {
    update();
    for (const repo of git.repos.openIds()) if (!shown.has(repo)) void request(repo, statusOnly);
  }

  function startTimer(): void {
    if (timer !== null) clearInterval(timer);
    timer = setInterval(readOthers, seconds() * 1000);
    timer.unref?.();
  }

  function update(): void {
    const now = Date.now();
    for (const [page, lease] of leases) if (now - lease.at > leaseMs) leases.delete(page);
    const open = new Set(git.repos.openIds());
    const next = new Set([...leases.values()].map((lease) => lease.repo).filter((repo): repo is string => repo !== null && open.has(repo)));
    for (const repo of next) {
      if (shown.has(repo)) continue;
      const watch = watchOf(repo);
      watch?.show(true);
      if (watch === null) void request(repo);
      else void watch.now();
    }
    for (const repo of shown) if (!next.has(repo)) watches.get(repo)?.show(false);
    const first = shown.size === 0 && next.size > 0;
    shown = next;
    if (first) {
      if (!subscribed) {
        subscribed = true;
        git.api.settings.subscribe(() => {
          if (timer !== null) startTimer();
        });
      }
      startTimer();
      for (const repo of open) if (!next.has(repo)) void request(repo, statusOnly);
    } else if (next.size === 0 && timer !== null) {
      clearInterval(timer);
      timer = null;
    }
  }

  return {
    data: {},
    actions: {
      refresh: async ({ repo }) => {
        await git.repos.ready();
        if (git.repos.pathOf(repo) === null) return null;
        const watch = shown.has(repo) ? watchOf(repo) : null;
        if (watch === null) await request(repo);
        else await watch.now();
        git.log.update(repo, true);
        return null;
      },
      showRepo: async ({ page, repo }) => {
        await git.repos.ready();
        if (repo === null) leases.delete(page);
        else leases.set(page, { repo, at: Date.now() });
        update();
        if (repo !== null && git.state.setupMoved(repo)) void request(repo, refsOnly);
        return null;
      },
    },
    versionsOf: (repo) => git.state.versions(repo),
    request,
    forget(repo) {
      watches.get(repo)?.stop();
      watches.delete(repo);
      slots.delete(repo);
      git.state.forget(repo);
      update();
    },
    shownIds: () => [...shown],
  };
}
