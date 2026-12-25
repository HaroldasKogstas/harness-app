import type { ClientMessage } from '@harness/protocol';
import { isHeld, isPrompt, isStep } from '@harness/protocol/held';
import { showsAhead } from '@harness/protocol/tabs-ahead';

export const lateMs = 10_000;

export type LateMessages = { add(message: ClientMessage): boolean; list(): ClientMessage[]; take(): ClientMessage[] };

export function createLateMessages(now: () => number = Date.now): LateMessages {
  let list: Array<{ message: ClientMessage; at: number }> = [];
  return {
    add(message) {
      if (isPrompt(message.type) || !(isStep(message.type) || isHeld(message.type))) return false;
      list.push({ message, at: now() });
      return true;
    },
    list: () => list.map(({ message }) => message),
    take() {
      const young = list.filter(({ message, at }) => showsAhead(message) || now() - at <= lateMs).map(({ message }) => message);
      list = [];
      return young;
    },
  };
}
