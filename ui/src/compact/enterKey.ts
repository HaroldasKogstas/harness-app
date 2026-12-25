import { useEffect } from 'react';
import { touchFirst } from './mode.ts';

const noText = new Set(['checkbox', 'radio', 'range', 'color', 'file']);

export function useEnterKey(): void {
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent): void => {
      if (event.key !== 'Enter' || event.isComposing || event.defaultPrevented || !touchFirst()) return;
      if (event.target instanceof HTMLInputElement && !noText.has(event.target.type)) event.target.blur();
    };
    document.addEventListener('keydown', onKeyDown);
    return () => document.removeEventListener('keydown', onKeyDown);
  }, []);
}
