import { starterOf, type ListedSession } from '@harness/protocol/sessions';
import { parsePeerKey, peerKey } from './devices/sidebar.ts';

export type Starter = { opens: string | null; who: string; text: string };

export type Starters = ReadonlyMap<string, Starter>;

export type StarterPlace = { self: string | null; nameOf(device: string): string | null; viewer: string | null };

const rawOf = (key: string): string => parsePeerKey(key)?.sessionId ?? key;

export function startersOf(sessions: ReadonlyMap<string, ListedSession>, { self, nameOf, viewer }: StarterPlace): Starters {
  const started = [...sessions.values()].flatMap((session) => {
    const by = starterOf(session);
    return by === null ? [] : [{ session, by }];
  });
  if (started.length === 0) return new Map();
  const byRaw = new Map([...sessions.keys()].map((key) => [rawOf(key), key]));
  return new Map(
    started.map(({ session, by }) => {
      const home = parsePeerKey(session.sessionId)?.device ?? self;
      const device = by.device ?? parsePeerKey(by.sessionId)?.device ?? home;
      const id = rawOf(by.sessionId);
      const at = device === null || device === self ? id : peerKey(device, id);
      const key = sessions.has(at) ? at : by.device === undefined ? byRaw.get(id) : undefined;
      const name = (key === undefined ? undefined : sessions.get(key)?.name) ?? by.name ?? null;
      const place = key === undefined ? device : (parsePeerKey(key)?.device ?? self);
      const pc = place === null || place === home ? '' : ` on ${nameOf(place) ?? 'another PC'}`;
      const who = `${name === null ? 'an agent' : `the agent of “${name}”`}${pc}`;
      return [session.sessionId, { opens: key ?? (viewer !== null && device === viewer ? id : null), who, text: `Started by ${who}` }] as const;
    }),
  );
}

export const sameStarters = (before: Starters, next: Starters): Starters => (JSON.stringify([...before]) === JSON.stringify([...next]) ? before : next);
