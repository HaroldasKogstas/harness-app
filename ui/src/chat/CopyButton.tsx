import { useEffect, useRef, useState } from 'react';
import { copyText } from '../bridge.ts';
import { Icon } from '../icons.tsx';

const copiedMs = 1200;

export function CopyButton({ text, label = 'Copy', title = label, className = '' }: { text: string; label?: string; title?: string; className?: string }) {
  const [copied, setCopied] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  useEffect(() => () => clearTimeout(timer.current), []);
  function copy(): void {
    copyText(text);
    setCopied(true);
    clearTimeout(timer.current);
    timer.current = setTimeout(() => setCopied(false), copiedMs);
  }
  return (
    <button type="button" aria-label={label} title={copied ? 'Copied' : title} data-copied={copied || undefined} onClick={copy} className={`flex h-[22px] items-center rounded-[2px] px-[7px] text-muted hover:bg-hover hover:text-text data-copied:opacity-100 ${className}`}>
      <Icon name={copied ? 'check' : 'copy'} className={`size-3 ${copied ? 'text-green' : ''}`} />
    </button>
  );
}
