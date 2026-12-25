import type { Alert, AlertResult, SoundKind } from './shared.ts';

export const catchUpMs = 2 * 60 * 1000;

export function soundDecision(alert: Alert, soundOn: (kind: SoundKind) => boolean, muted: boolean): AlertResult {
  if (alert.late) return 'late';
  if (alert.unimportant) return 'unimportant';
  if (alert.mutedSession) return 'session-muted';
  if (alert.quiet) return 'quiet';
  if (alert.seen && !alert.elsewhere) return 'seen';
  if (!soundOn(alert.kind)) return 'off';
  return muted ? 'muted' : 'queued';
}

const calls = (alert: Alert): boolean => !alert.late && !alert.unimportant && !alert.mutedSession && !alert.quiet && (!alert.seen || alert.elsewhere);

export function notifies(alert: Alert, notificationOn: (kind: SoundKind) => boolean): boolean {
  return calls(alert) && notificationOn(alert.kind) && (!alert.focused || alert.away);
}

export type PlayResult = { result: 'played' | 'failed' | 'no-file'; file?: string };

export type AlertQueueOptions = {
  files(kind: SoundKind): Promise<string[]>;
  play(file: string): Promise<boolean>;
  random?: () => number;
};

export function createAlertQueue(options: AlertQueueOptions): { enqueue(kind: SoundKind, done?: (result: PlayResult) => void): boolean; idle(): Promise<void> } {
  const random = options.random ?? Math.random;
  const waiting: Array<{ kind: SoundKind; done: ((result: PlayResult) => void) | undefined }> = [];
  const last = new Map<string, string>();
  let running: Promise<void> | null = null;

  async function playOne(kind: SoundKind): Promise<PlayResult> {
    const files = await options.files(kind);
    if (files.length === 0) return { result: 'no-file' };
    const set = files.join('\n');
    const others = files.length > 1 ? files.filter((file) => file !== last.get(set)) : files;
    const order = others.map((file) => ({ file, at: random() })).sort((a, b) => a.at - b.at).map((item) => item.file);
    for (const file of order) {
      if (await options.play(file)) {
        last.set(set, file);
        return { result: 'played', file };
      }
    }
    return { result: 'failed' };
  }

  async function drain(): Promise<void> {
    for (let item = waiting.shift(); item !== undefined; item = waiting.shift()) {
      const result = await playOne(item.kind).catch((): PlayResult => ({ result: 'failed' }));
      item.done?.(result);
    }
    running = null;
  }

  return {
    enqueue(kind, done) {
      if (waiting.some((item) => item.kind === kind)) return false;
      waiting.push({ kind, done });
      running ??= drain();
      return true;
    },
    idle: () => running ?? Promise.resolve(),
  };
}
