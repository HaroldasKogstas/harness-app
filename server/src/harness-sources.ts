import { readApplies } from '@harness/protocol/builds';
import { readUpdate } from '@harness/protocol/update';
import type { CoreHarnessEvents } from './harness-events.ts';

export type HarnessSourcesOptions = {
  emit: CoreHarnessEvents['emit'];
  dataDir: string;
  settings: { notice(): string | null; noticeAt(): number | null; subscribe(listener: () => void): () => void };
  watchBuilds(dataDir: string, onChange: () => void): () => void;
  crash?: string | undefined;
};

export function watchHarnessSources(options: HarnessSourcesOptions): () => void {
  const told = new Set<string>();
  let lastEdit: string | null = null;

  function builds(): void {
    for (const apply of readApplies(options.dataDir)) {
      if (apply.ok || told.has(apply.time)) continue;
      told.add(apply.time);
      const at = Date.parse(apply.time);
      options.emit({ kind: 'rolled-back', build: apply.build, detail: apply.error ?? 'The build failed.', ...(Number.isFinite(at) ? { at } : {}) });
    }
    const last = readUpdate(options.dataDir).last;
    if (last === null || told.has(`update:${last.time}`)) return;
    told.add(`update:${last.time}`);
    const at = Date.parse(last.time);
    options.emit({ kind: 'updated', ok: last.ok, detail: last.text, ...(Number.isFinite(at) ? { at } : {}) });
  }

  function settings(): void {
    const next = options.settings.notice();
    const at = options.settings.noticeAt();
    const edit = next === null ? null : `${at}:${next}`;
    if (next !== null && edit !== lastEdit) options.emit({ kind: 'settings', detail: next, ...(at === null ? {} : { at }) });
    lastEdit = edit;
  }

  if (options.crash !== undefined && options.crash !== '') options.emit({ kind: 'crashed', part: 'engine server', detail: options.crash });
  builds();
  settings();
  const stops = [options.watchBuilds(options.dataDir, builds), options.settings.subscribe(settings)];
  return () => {
    for (const stop of stops) stop();
  };
}
