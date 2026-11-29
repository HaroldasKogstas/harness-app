import { useEffect, useState } from 'react';
import type { GitUi } from '../Page.tsx';

const known = new Map<string, string | null>();
const asked = new Map<string, Promise<string | null>>();
const broken = new Set<string>();

export const avatarBroken = (url: string): void => {
  broken.add(url);
};

export function useAvatar(api: GitUi, email: string): string | null {
  const on = api.useSetting('avatarsFromWeb') === true;
  const key = email.trim().toLowerCase();
  const [url, setUrl] = useState<string | null>(on ? (known.get(key) ?? null) : null);
  useEffect(() => {
    if (!on || key === '') {
      setUrl(null);
      return;
    }
    if (known.has(key)) {
      setUrl(known.get(key) ?? null);
      return;
    }
    let live = true;
    let ask = asked.get(key);
    if (ask === undefined) {
      ask = api.call('avatar', { email: key }).then(
        (answer) => answer.url,
        () => null,
      );
      asked.set(key, ask);
    }
    void ask.then((found) => {
      known.set(key, found);
      asked.delete(key);
      if (live) setUrl(found);
    });
    return () => {
      live = false;
    };
  }, [api, on, key]);
  return on && url !== null && !broken.has(url) ? url : null;
}
