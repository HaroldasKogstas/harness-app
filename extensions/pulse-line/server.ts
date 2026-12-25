import { defineServer, turnRuns } from '@harness/extension-api';
import { busyOf, flowing, historyMs, nextPulse, seriesOf, startPulse, step, sumOf, type PulseEvent, type PulseState } from './pulse.ts';
import { shared } from './shared.ts';
import { repliesOf, type ReplyFile } from './replies.ts';

const keptFiles = 2000;

export default defineServer(shared, (api) => {
  const pulses = new Map<string, PulseState>();
  const streamed = new Set<string>();
  const running = new Set<string>();
  const files = new Map<string, ReplyFile>();
  let timer: ReturnType<typeof setInterval> | null = null;

  function tick(): void {
    const now = Date.now();
    for (const [sessionId, state] of pulses) {
      if (flowing(state, now)) api.changed('pulse', sessionId);
      else pulses.delete(sessionId);
    }
    api.changed('all');
    if (pulses.size === 0 && timer !== null) {
      clearInterval(timer);
      timer = null;
    }
  }

  function take(sessionId: string, event: PulseEvent): void {
    pulses.set(sessionId, nextPulse(pulses.get(sessionId) ?? startPulse(event.at), event));
    if (timer === null) timer = setInterval(tick, step);
  }

  api.core.output.subscribe((event) => {
    streamed.add(event.sessionId);
    take(event.sessionId, event);
  });
  api.core.transcripts.subscribe((event) => {
    if (event.type === 'gone') files.delete(event.file.path);
    if (event.type !== 'lines' || (event.file.kind !== 'transcript' && event.file.kind !== 'subagent')) return;
    const now = Date.now();
    const file = files.get(event.file.path) ?? { message: null, counted: 0, asked: null, from: null };
    files.delete(event.file.path);
    files.set(event.file.path, file);
    if (files.size > keptFiles) files.delete(files.keys().next().value ?? event.file.path);
    const replies = repliesOf(file, event.lines, now - historyMs);
    if (event.file.kind === 'transcript' && streamed.has(event.file.sessionId)) return;
    if (replies.length === 0) return;
    const tokens = replies.reduce((total, reply) => total + reply.tokens, 0);
    take(event.file.sessionId, { kind: 'reply', at: now, tokens, from: Math.min(...replies.map((reply) => reply.from)), to: Math.max(...replies.map((reply) => reply.to)) });
  });
  api.core.states.subscribe((event) => {
    if (event.type !== 'session-state') return;
    const now = Date.now();
    const runs = event.state.state === 'running';
    const ran = running.has(event.sessionId);
    if (runs) running.add(event.sessionId);
    else running.delete(event.sessionId);
    const state = pulses.get(event.sessionId);
    if (runs && !ran && !streamed.has(event.sessionId)) take(event.sessionId, { kind: 'busy', at: now });
    if (!runs && state !== undefined && busyOf(state) && (!turnRuns(event.state) || !streamed.has(event.sessionId))) take(event.sessionId, { kind: 'end', at: now });
  });

  return {
    data: {
      pulse: (sessionId) => {
        const state = pulses.get(sessionId);
        return state === undefined ? null : seriesOf(state, Date.now());
      },
      all: () => sumOf(pulses.values(), Date.now()),
    },
    actions: {},
  };
});
