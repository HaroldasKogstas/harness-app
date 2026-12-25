import { useState } from 'react';
import type { PathStay } from '@harness/protocol/network-paths';
import { bridge } from './bridge.ts';
import { Icon } from './icons.tsx';
import type { PathLink, Stay } from './usePathMoves.ts';

const nameOf = (file: string): string => file.split(/[\\/]/).filter(Boolean).at(-1) ?? file;

export function staysText(files: readonly string[], paths: Pick<PathLink, 'name' | 'here'>): string {
  const [first = ''] = files;
  const rest = files.length === 1 ? '' : ` and ${files.length - 1} more`;
  return `${paths.name} cannot open ${nameOf(first)}${rest}: no shared folder of ${paths.here} holds ${files.length === 1 ? 'it' : 'them'}.`;
}

export function PathStays({ stays, paths, onAttach }: { stays: readonly Stay[]; paths: PathLink; onAttach(files: readonly Stay[]): void }) {
  const files = paths.attach === undefined ? [] : stays.filter((stay) => stay.own && !stay.folder);
  return (
    <div role="status" data-testid="path-stays" className="flex flex-wrap items-center gap-x-3 gap-y-1.5 text-sm text-acc2">
      <span className="min-w-0 [overflow-wrap:anywhere]" title={stays.map((stay) => stay.path).join('\n')}>
        {staysText(stays.map((stay) => stay.path), paths)}
      </span>
      {files.length > 0 && (
        <button type="button" onMouseDown={(event) => event.preventDefault()} onClick={() => onAttach(files)} className="btn btn-secondary h-6 px-2 text-sm">
          {files.length === 1 ? 'Attach the file' : `Attach ${files.length} files`}
        </button>
      )}
    </div>
  );
}

export function HostStays({ stays, name, here, onCopied, onClose }: { stays: readonly PathStay[]; name: string; here: string; onCopied(): void; onClose(): void }) {
  const [copy, setCopy] = useState<{ error: string | null } | null>(null);
  const [first] = stays;
  const copyFile = stays.length === 1 && first?.folder === false ? bridge()?.copyFile : undefined;
  return (
    <div role="status" data-testid="path-stays" className="flex flex-none items-center gap-3 border-t border-line bg-tint py-1.5 pr-2 pl-4 text-sm text-acc2">
      <span className="min-w-0 flex-1 [overflow-wrap:anywhere]" title={stays.map((stay) => stay.path).join('\n')}>
        {copy === null ? staysText(stays.map((stay) => stay.path), { name, here }) : (copy.error ?? `${nameOf(first?.path ?? '')} is on the clipboard. Paste it into the Prompt box to attach it.`)}
      </span>
      {copyFile !== undefined && copy === null && (
        <button
          type="button"
          onClick={() =>
            void copyFile(first?.file ?? '').then((error) => {
              setCopy({ error });
              onCopied();
            })
          }
          className="btn btn-secondary h-6 flex-none px-2 text-sm"
        >
          Copy the file
        </button>
      )}
      <button type="button" aria-label="Close" title="Close" onClick={onClose} className="btn btn-plain size-6 flex-none p-0">
        <Icon name="x" className="size-3.5" />
      </button>
    </div>
  );
}
