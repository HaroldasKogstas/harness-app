import type { Alert, SoundKind } from './shared.ts';

const calls = (alert: Alert): boolean => !alert.late && !alert.unimportant && !alert.quiet && (!alert.seen || alert.elsewhere);

export function alerts(alert: Alert, soundOn: (kind: SoundKind) => boolean): boolean {
  return calls(alert) && soundOn(alert.kind);
}

export function notifies(alert: Alert, notificationOn: (kind: SoundKind) => boolean): boolean {
  return calls(alert) && notificationOn(alert.kind) && (!alert.focused || alert.away);
}

export type AlertQueueOptions = {
  files(kind: SoundKind): Promise<string[]>;
  play(file: string): Promise<boolean>;
  random?: () => number;
};

export function createAlertQueue(options: AlertQueueOptions): { enqueue(kind: SoundKind): void; idle(): Promise<void> } {
  const random = options.random ?? Math.random;
  const waiting: SoundKind[] = [];
  const last = new Map<string, string>();
  let running: Promise<void> | null = null;

  async function playOne(kind: SoundKind): Promise<void> {
    const files = await options.files(kind);
    const set = files.join('\n');
    const others = files.length > 1 ? files.filter((file) => file !== last.get(set)) : files;
    const order = others.map((file) => ({ file, at: random() })).sort((a, b) => a.at - b.at).map((item) => item.file);
    for (const file of order) {
      if (await options.play(file)) {
        last.set(set, file);
        return;
      }
    }
  }

  async function drain(): Promise<void> {
    for (let kind = waiting.shift(); kind !== undefined; kind = waiting.shift()) await playOne(kind).catch(() => {});
    running = null;
  }

  return {
    enqueue(kind) {
      if (!waiting.includes(kind)) waiting.push(kind);
      running ??= drain();
    },
    idle: () => running ?? Promise.resolve(),
  };
}
