import { useEffect, useState, useSyncExternalStore, type ReactNode } from 'react';
import { useFocusBack } from './focus-back.ts';

type Opened = { id: number; render(close: () => void): ReactNode };

let opened: readonly Opened[] = [];
let hosts: readonly object[] = [];
let next = 1;
const listeners = new Set<() => void>();

const emit = (): void => {
  for (const listener of listeners) listener();
};

const subscribe = (listener: () => void): (() => void) => {
  listeners.add(listener);
  return () => listeners.delete(listener);
};

export const dialogOpen = (): boolean => opened.length > 0;

export function openDialog(render: (close: () => void) => ReactNode): () => void {
  const id = next++;
  const close = (): void => {
    opened = opened.filter((item) => item.id !== id);
    emit();
  };
  opened = [...opened, { id, render }];
  emit();
  return close;
}

export function DialogHost() {
  const [token] = useState(() => ({}));
  const top = useSyncExternalStore(subscribe, () => opened.at(-1));
  const last = useSyncExternalStore(subscribe, () => hosts.at(-1));
  useEffect(() => {
    hosts = [...hosts, token];
    emit();
    return () => {
      hosts = hosts.filter((host) => host !== token);
      emit();
    };
  }, [token]);
  useFocusBack(top !== undefined && last === token);
  if (top === undefined || last !== token) return null;
  return (
    <div key={top.id} className="contents">
      {top.render(() => {
        opened = opened.filter((item) => item.id !== top.id);
        emit();
      })}
    </div>
  );
}
