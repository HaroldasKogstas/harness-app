import type { ChatsOptions } from '../../server/src/chat/chats.ts';

export function chatFakes(): Omit<ChatsOptions, 'sessions' | 'transcripts'> {
  const scrolls = new Map<string, NonNullable<ReturnType<ChatsOptions['scrolls']['get']>>>();
  const views = new Map<string, NonNullable<ReturnType<ChatsOptions['views']['get']>>>();
  const closed = new Map<string, string>();
  return {
    live: { get: () => null, subscribe: () => () => {} },
    states: { running: () => true, subscribe: () => () => {} },
    starting: () => false,
    scrolls: { get: (sessionId) => scrolls.get(sessionId) ?? null, set: (sessionId, scroll) => void (scroll === null ? scrolls.delete(sessionId) : scrolls.set(sessionId, scroll)) },
    views: { get: (sessionId) => views.get(sessionId) ?? null, set: (sessionId, view) => void views.set(sessionId, view) },
    asks: { closed: (sessionId) => closed.get(sessionId) ?? null, close: (sessionId, target) => void closed.set(sessionId, target) },
    prompts: { parts: () => null },
    settings: { current: () => ({ defaultTranscriptView: 'normal', proseWidth: 'text' }), subscribe: () => () => {} },
    search: { searchSession: async () => [] },
    log: () => {},
  };
}
