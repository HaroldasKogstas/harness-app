import type { ListedSession, SessionListEvent, TranscriptEvent } from '@harness/extension-api';
import type { CoreSessionList } from '../sessions/session-list.ts';
import type { TranscriptWatcher } from '../transcript/watcher.ts';
import type { Incognito } from './incognito.ts';

export type JoinedSessions = { shown: CoreSessionList; known: CoreSessionList };

export function joinSessions(list: CoreSessionList, incognito: Pick<Incognito, 'list' | 'get' | 'isSession' | 'subscribe'>): JoinedSessions {
  const get = (sessionId: string): ListedSession | undefined => incognito.get(sessionId) ?? list.get(sessionId);
  const links: CoreSessionList['links'] = (sessionId) => (incognito.isSession(sessionId) ? { link: null, forks: [], children: [], chain: [sessionId], newest: sessionId } : list.links(sessionId));
  const known: CoreSessionList = { ...list, get, links };
  return {
    known,
    shown: {
      ...known,
      list: () => [...list.list(), ...incognito.list()],
      subscribe(listener: (event: SessionListEvent) => void) {
        const stops = [list.subscribe(listener), incognito.subscribe(listener)];
        return () => stops.forEach((stop) => stop());
      },
    },
  };
}

export const joinTranscripts = (files: TranscriptWatcher, incognito: Pick<Incognito, 'onTranscript'>): TranscriptWatcher => ({
  ...files,
  subscribe(listener: (event: TranscriptEvent) => void) {
    const stops = [files.subscribe(listener), incognito.onTranscript(listener)];
    return () => stops.forEach((stop) => stop());
  },
});
