import { useEffect, useRef, useState } from 'react';
import type { CopyButtonProps } from '@harness/extension-api';
import { copyText } from '../bridge.ts';
import { Icon } from '../icons.tsx';

const copiedMs = 1200;

function useCopy(text: string): [copied: boolean, copy: () => void] {
  const [copied, setCopied] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  useEffect(() => () => clearTimeout(timer.current), []);
  const copy = (): void => {
    copyText(text);
    setCopied(true);
    clearTimeout(timer.current);
    timer.current = setTimeout(() => setCopied(false), copiedMs);
  };
  return [copied, copy];
}

export function CopyTextButton({ text, className = 'btn btn-secondary', children, ...rest }: CopyButtonProps) {
  const [copied, copy] = useCopy(text);
  return (
    <button type="button" {...rest} onClick={copy} className={className}>
      <span className="grid items-center justify-items-center after:invisible after:col-start-1 after:row-start-1 after:content-['Copied']">
        <span className={`col-start-1 row-start-1 ${copied ? 'invisible' : ''}`}>{children}</span>
        {copied && <span className="col-start-1 row-start-1">Copied</span>}
      </span>
    </button>
  );
}

export function CopyButton({ text, label = 'Copy', title = label, className = '' }: { text: string; label?: string; title?: string; className?: string }) {
  const [copied, copy] = useCopy(text);
  return (
    <button type="button" aria-label={label} title={copied ? 'Copied' : title} data-copied={copied || undefined} onClick={copy} className={`flex h-[22px] items-center rounded-[2px] px-[7px] text-muted hover:bg-hover hover:text-text data-copied:opacity-100 ${className}`}>
      <Icon name={copied ? 'check' : 'copy'} className={`size-3 ${copied ? 'text-green' : ''}`} />
    </button>
  );
}
