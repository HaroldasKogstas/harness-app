import { useEffect, useState } from 'react';
import type { z } from '@harness/extension-api';
import type { CommitDetails } from '../../shared.ts';
import type { RegionProps } from '../Page.tsx';
import { localSpec, specOf, type Target } from '../Details.tsx';
import { errorText, type Changed } from '../FileList.tsx';

export type Details = z.infer<typeof CommitDetails>;
type Read = { details: Details | null; files: Changed[] | null; error: string | null };

const most = 30;
const kept = new Map<string, Read>();
const nothing: Read = { details: null, files: null, error: null };

function keep(key: string, read: Read): void {
  kept.delete(key);
  kept.set(key, read);
  if (kept.size > most) kept.delete(kept.keys().next().value ?? '');
}

export function useTarget({ api, page }: RegionProps, target: Target): Read & { version: number } {
  const repo = page.repo ?? '';
  const spec = specOf(target);
  const place = JSON.stringify([repo, spec]);
  const status = api.useData('status', page.repo)?.version ?? 0;
  const version = localSpec(spec) ? status : 0;
  const refs = api.useData('repo', page.repo)?.versions.refs ?? 0;
  const [, setRound] = useState(0);
  const sha = target.kind === 'commit' ? target.sha : null;
  const whole = target.kind !== 'commit' || target.stash === true;
  useEffect(() => {
    let live = true;
    const read = async (): Promise<void> => {
      const details = sha === null ? null : await api.call('commitDetails', { repo, sha });
      const files = details !== null && !whole && details.moreFiles === 0 ? details.files : (await api.call('changedFiles', { repo, spec, from: 0, count: 1_000_000 })).files;
      keep(place, { details, files, error: null });
    };
    read()
      .catch((error: unknown) => {
        if (kept.get(place)?.files == null) keep(place, { ...nothing, error: errorText(error) });
      })
      .finally(() => live && setRound((round) => round + 1));
    return () => {
      live = false;
    };
  }, [api, place, version, refs]);
  return { ...(kept.get(place) ?? nothing), version };
}
