import type { ReactNode } from 'react';
import type { GitUi } from '../Page.tsx';

export function PlaceNote({ api, className = '' }: { api: GitUi; className?: string }) {
  return api.opensPaths() ? null : <p className={`text-sm text-faint ${className}`}>From this device, the folder must be inside a Project of the PC.</p>;
}

export function Field({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div data-git-field="" className="flex items-center gap-3">
      <span className="w-[120px] flex-none text-muted">{label}</span>
      <div className="flex min-w-0 flex-1 items-center gap-2">{children}</div>
    </div>
  );
}
