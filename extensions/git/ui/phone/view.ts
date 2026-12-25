import { useEffect, useRef, useState } from 'react';
import type { GitUi } from '../Page.tsx';
import { keepLast } from '../kept.ts';
import { defaultView, type View } from '../sidebar/menus.ts';

export function useRepoView(api: GitUi, repo: string): { ready: boolean; view: View; patch(part: Partial<View>): void } {
  const stored = keepLast('view', repo, api.useData('view', repo));
  const [local, setLocal] = useState<Partial<View>>({});
  const running = useRef(0);
  const latest = useRef<View>(defaultView);
  latest.current = { ...defaultView, ...(stored ?? {}), ...local };
  useEffect(() => {
    if (running.current === 0) setLocal({});
  }, [stored]);
  const patch = (part: Partial<View>): void => {
    latest.current = { ...latest.current, ...part };
    setLocal((old) => ({ ...old, ...part }));
    running.current++;
    const settle = (): void => {
      running.current--;
      window.setTimeout(() => running.current === 0 && setLocal({}), 300);
    };
    api.call('setView', { repo, patch: part }).then(settle, settle);
  };
  return { ready: stored !== undefined, view: latest.current, patch };
}
