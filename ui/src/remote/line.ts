import { checkEnds, remoteSocketClose } from '@harness/protocol/remote-frame';
import { createAlive } from './alive.ts';

export type LineView = 'up' | 'offline' | 'lost';

export type LineSocket = { ping(): void; unsent(): number; drop(): void };

export type LineHost = {
  dial(): void;
  look(): Promise<number | null>;
  ended(): void;
  show(view: LineView): void;
  visible(): boolean;
  online(): boolean;
  busy(): boolean;
  rests: boolean;
};

export type Line = {
  dialed(socket: LineSocket): void;
  opened(): void;
  ready(): void;
  heard(): void;
  answered(): void;
  asks(): void;
  closed(code: number): void;
  network(there?: boolean): void;
  seen(): void;
};

export const dialMs = { first: 4_000, later: 8_000 };

export const againMs = [1_000, 1_000, 1_000, 5_000, 5_000, 5_000, 5_000, 5_000, 5_000, 5_000, 5_000, 20_000];

const offlineAgainMs = 5_000;

const hiddenAgainMs = 10_000;

const youngMs = 700;

const beatMs = 1_000;

const lookFirstMs = 1_500;

const lookAgainMs = 1_000;

const lookLongMs = 3_000;

const silentMs = 900;

const graceMs = 400;

const firstDataMs = 40_000;

export const restMs = 30_000;

const restAgainMs = 5_000;

export const wordsMs = { lost: 700, silent: 2_500, woke: 2_000, first: 4_000 };

export function createLine(host: LineHost): Line {
  const now = Date.now;
  const alive = createAlive(now);
  let phase: 'dialing' | 'open' | 'between' | 'resting' | 'ended' = 'between';
  let socket: LineSocket | null = null;
  let ready = false;
  let began = now();
  let sure = false;
  let tries = 0;
  let turn = 0;
  let probed = -1;
  let down: { at: number; first: boolean } | null = { at: now(), first: true };
  let woke = -Infinity;
  let network = true;
  let networkAt = -Infinity;
  let unsent = 0;
  let shown: LineView = 'up';
  let shownAt = 0;
  let heardAt = 0;
  let step: ReturnType<typeof setTimeout> | undefined;
  let search: ReturnType<typeof setTimeout> | undefined;
  let searches = 0;
  let rest: { due: number; timer: ReturnType<typeof setTimeout> } | null = null;
  let beat: ReturnType<typeof setInterval> | undefined;

  const offline = (): boolean => !network || !host.online();
  const silent = (): boolean => phase === 'open' && ready && alive.silence() > 0;

  const review = (): void => {
    let view: LineView = 'up';
    const at = now();
    if (host.visible() && phase !== 'resting' && phase !== 'ended') {
      const away = offline();
      const stays = shown !== 'up' && (down !== null || heardAt <= shownAt);
      const [quiet, limit] = down === null ? [alive.silence(), away ? silentMs : wordsMs.silent] : phase === 'open' ? [at - began, wordsMs.first] : [at - down.at, away ? 0 : down.first ? wordsMs.first : wordsMs.lost];
      if (stays || (quiet > 0 && quiet >= limit && at - woke >= (away ? silentMs : wordsMs.woke))) view = away || (shown === 'offline' && at - networkAt < wordsMs.woke) ? 'offline' : 'lost';
    }
    if (view === shown) return;
    if (shown === 'up') shownAt = at;
    shown = view;
    host.show(view);
  };
  const reviewIn = (ms: number): void => void setTimeout(review, ms + 10);
  const wentDown = (): void => {
    if (down !== null) return;
    down = { at: now(), first: false };
    reviewIn(wordsMs.lost);
  };

  const stopSearch = (): void => {
    searches += 1;
    clearTimeout(search);
    search = undefined;
  };
  const stop = (next: 'resting' | 'ended'): void => {
    turn += 1;
    clearTimeout(step);
    clearInterval(beat);
    beat = undefined;
    stopSearch();
    phase = next;
    socket?.drop();
    socket = null;
  };
  const end = (): void => {
    stop('ended');
    review();
    host.ended();
  };
  const dial = (there = false): void => {
    turn += 1;
    clearTimeout(step);
    phase = 'between';
    sure = there;
    socket?.drop();
    socket = null;
    host.dial();
  };
  const give = (): void => {
    wentDown();
    tries += 1;
    dial();
  };
  const dialLater = (): void => {
    if (host.rests && !host.visible() && !host.busy()) return stop('resting');
    const wait = !host.visible() ? hiddenAgainMs : offline() ? offlineAgainMs : (againMs[tries] ?? againMs.at(-1) ?? 0);
    step = setTimeout(give, wait);
  };
  const searchIn = (ms: number): void => {
    clearTimeout(search);
    search = setTimeout(() => {
      const mine = ++searches;
      const from = now();
      void host.look().then((status) => {
        if (mine !== searches) return;
        if (checkEnds(status)) return end();
        const took = now() - from;
        if (status !== null && status < 500 && (phase === 'between' || (!sure && now() - began > 2 * took + graceMs))) {
          tries = 0;
          dial(true);
        }
        searchIn(!host.visible() ? hiddenAgainMs : offline() ? offlineAgainMs : tries < againMs.length ? lookAgainMs : lookLongMs);
      });
    }, ms);
  };

  const probe = (): void => {
    if (probed === turn) return;
    probed = turn;
    const mine = turn;
    const still = (): boolean => mine === turn && silent();
    const done = (): void => void (mine === turn && (probed = -1));
    setTimeout(() => {
      if (!still()) return done();
      review();
      const from = now();
      void host.look().then((status) => {
        if (!still() || status === null) return done();
        if (checkEnds(status)) return end();
        setTimeout(() => (still() ? give() : done()), Math.max(graceMs, 4 * (now() - from)));
      });
    }, silentMs);
  };
  const ask = (): void => {
    socket?.ping();
    probe();
  };
  const wake = (): void => {
    alive.wakes();
    ask();
  };
  const lost = (): void => {
    if (ready || now() - began > firstDataMs) return give();
    const mine = turn;
    void host.look().then((status) => {
      if (mine !== turn) return;
      if (status === null) give();
      else alive.asks();
    });
  };
  const tick = (): void => {
    if (!host.visible() && !host.busy()) return;
    if (phase === 'open' && socket !== null) {
      const left = socket.unsent();
      if (left < unsent) alive.heard();
      unsent = left;
      const next = alive.tick();
      if (next === 'ask') ask();
      if (next === 'lost') lost();
    }
    review();
  };
  const dialNow = (): void => {
    down ??= { at: now(), first: false };
    tries = 0;
    dial();
  };
  const nudge = (): void => {
    if (phase === 'open' && ready) wake();
    else if (phase === 'between' || phase === 'resting' || (phase === 'dialing' && now() - began >= youngMs)) dialNow();
  };

  const restNow = (): void => {
    rest = null;
    if (host.visible() || phase === 'ended') return;
    if (host.busy()) return restIn(restAgainMs);
    stop('resting');
  };
  const restIn = (ms: number): void => {
    rest = { due: now() + ms, timer: setTimeout(restNow, ms) };
  };
  if (host.rests && !host.visible()) restIn(restMs);

  return {
    dialed(next) {
      turn += 1;
      socket = next;
      phase = 'dialing';
      ready = false;
      began = now();
      clearTimeout(step);
      step = setTimeout(give, tries < 2 && !sure ? dialMs.first : dialMs.later);
      beat ??= setInterval(tick, beatMs);
      if (search === undefined) searchIn(lookFirstMs);
    },
    opened() {
      clearTimeout(step);
      stopSearch();
      phase = 'open';
      began = now();
      unsent = 0;
      alive.opened();
      review();
    },
    ready() {
      ready = true;
      sure = false;
      tries = 0;
      down = null;
      review();
    },
    heard() {
      heardAt = now();
      alive.heard();
    },
    answered() {
      alive.answered();
      review();
    },
    asks() {
      if (phase === 'between' || phase === 'resting') return nudge();
      if (phase !== 'open') return;
      alive.asks();
      ask();
    },
    closed(code) {
      if (phase === 'ended' || phase === 'resting') return;
      turn += 1;
      clearTimeout(step);
      socket = null;
      const next = remoteSocketClose(code);
      if (next === 'ended') return end();
      wentDown();
      phase = 'between';
      if (next === 'now') return dial();
      if (search === undefined) searchIn(lookAgainMs);
      dialLater();
    },
    network(there = network) {
      network = there;
      if (!offline()) {
        networkAt = now();
        reviewIn(wordsMs.woke);
        return nudge();
      }
      if (phase === 'open' && ready) wake();
      reviewIn(silentMs);
    },
    seen() {
      if (!host.visible()) {
        if (host.rests && rest === null) restIn(restMs);
        return review();
      }
      const slept = rest !== null && now() >= rest.due;
      clearTimeout(rest?.timer);
      rest = null;
      woke = now();
      reviewIn(wordsMs.woke);
      if (slept && phase === 'open') dialNow();
      else nudge();
    },
  };
}

const lookMs = 3_000;

export const lookAtPc = (): Promise<number | null> =>
  fetch('/', { method: 'HEAD', cache: 'no-store', signal: AbortSignal.timeout(lookMs) }).then(
    (response) => response.status,
    () => null,
  );
