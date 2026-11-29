import type { SessionOptions } from '../../server/src/session.ts';

export function sessionHooks(): Pick<SessionOptions, 'records' | 'onCut' | 'onTurnEdge' | 'onStart' | 'onRateLimit' | 'states'> {
  return {
    records: { start: () => {}, tool: () => {}, end: () => {} },
    onCut: () => {},
    onTurnEdge: () => {},
    onStart: () => {},
    onRateLimit: () => {},
    states: () => ({ sent: () => {}, prompt: () => {}, waiting: () => {}, answered: () => {}, result: () => {}, tasks: () => {}, stopped: () => {}, limitWait: () => {}, detach: () => {} }),
  };
}
