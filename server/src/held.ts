import type { ServerMessage } from '@harness/protocol';

export type Outcome = { stays: boolean | Promise<boolean> };

export type HeldMarks = {
  has(mark: string): boolean;
  take(mark: string, run: () => Promise<Outcome>): { started: Promise<unknown>; done: Promise<void> };
  give(mark: string, answer: ServerMessage, size: number): void;
  wait(mark: string, send: (answer: ServerMessage) => void): void;
};

type Held = { stays: Promise<boolean>; answer: ServerMessage | null; waits: Array<(answer: ServerMessage) => void> };

const largeAnswer = 50_000;

export const largeAnswerMs = 60_000;

export function createHeldMarks(most = 500): HeldMarks {
  const marks = new Map<string, Held>();
  const take: HeldMarks['take'] = (mark, run) => {
    const known = marks.get(mark);
    if (known !== undefined) return { started: Promise.resolve(), done: known.stays.then((stays) => (stays ? undefined : take(mark, run).done)) };
    const held: Held = { stays: Promise.resolve(false), answer: null, waits: [] };
    marks.set(mark, held);
    const started = run();
    held.stays = started.then(({ stays }) => stays).catch(() => false);
    for (const old of marks.keys()) {
      if (marks.size <= most) break;
      marks.delete(old);
    }
    return {
      started,
      done: held.stays.then((stays) => {
        if (!stays && marks.get(mark) === held) marks.delete(mark);
      }),
    };
  };
  return {
    has: (mark) => marks.has(mark),
    take,
    give(mark, answer, size) {
      const held = marks.get(mark);
      if (held === undefined) return;
      held.answer = answer;
      for (const send of held.waits.splice(0)) send(answer);
      if (size > largeAnswer) setTimeout(() => marks.get(mark) === held && marks.delete(mark), largeAnswerMs).unref();
    },
    wait(mark, send) {
      const held = marks.get(mark);
      if (held === undefined) return;
      if (held.answer === null) held.waits.push(send);
      else send(held.answer);
    },
  };
}
