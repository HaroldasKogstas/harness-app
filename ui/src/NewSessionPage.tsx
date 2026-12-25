import { useMemo, useRef, type ReactNode } from 'react';
import type { NewSessionActionSpec } from '@harness/extension-api';
import { bridge } from './bridge.ts';
import { ChatContext, noChat, type FileActions } from './chat/context.ts';
import { usePhone } from './compact/mode.ts';
import { PhoneMenu } from './compact/screen.tsx';
import { useFileDrop } from './fileDrop.tsx';
import { GlyphWater } from './GlyphWater.tsx';
import { Icon } from './icons.tsx';

export function dropTarget(actions: readonly NewSessionActionSpec[], file: string): NewSessionActionSpec | undefined {
  const name = file.toLowerCase();
  return actions.find((action) => action.drop?.extensions.some((extension) => name.endsWith(extension.toLowerCase())) === true);
}

export function NewSessionActions({ actions, off }: { actions: readonly NewSessionActionSpec[]; off?: string | undefined }) {
  const phone = usePhone();
  if (actions.length === 0) return null;
  if (phone) return <PhoneMenu items={actions.map((action) => ({ id: action.id, label: action.title, icon: <Icon name="update" />, run: action.run, ...(off === undefined ? {} : { off }) }))} />;
  return (
    <div role="group" aria-label="New Session actions" className="flex gap-1.5">
      {actions.map((action) => (
        <button key={action.id} type="button" disabled={off !== undefined} title={off} className="btn btn-plain h-7 px-2" onClick={() => action.run()}>
          {action.title}
        </button>
      ))}
    </div>
  );
}

export function NewSessionPage({ options, box, sent, summary, actions = [], files, water = false }: { options?: ReactNode; box?: ReactNode; sent?: ReactNode; summary?: ReactNode; actions?: readonly NewSessionActionSpec[]; files?: FileActions; water?: boolean }) {
  const phone = usePhone();
  const droppable = actions.some((action) => action.drop !== undefined);
  const veil = water ? ' water-veil' : '';
  const drop = useRef<((files: File[]) => void) | null>(null);
  const chat = useMemo(() => ({ ...noChat, drop, ...(files === undefined ? {} : { files }) }), [files]);
  const dropped = useFileDrop(() => drop.current !== null, (list) => drop.current?.(list));
  const prompt = <ChatContext value={chat}>{box}</ChatContext>;
  return (
    <div className="relative flex min-h-0 flex-1 flex-col">
      {water && sent === undefined && <GlyphWater />}
      {dropped.hint}
      {sent}
      <div
        data-testid="new-session-page"
        hidden={sent !== undefined}
        className="relative min-h-0 flex-1 overflow-y-auto"
        onDragLeave={dropped.area.onDragLeave}
        onDragOver={(event) => {
          dropped.area.onDragOver(event);
          if (droppable && event.dataTransfer.types.includes('Files')) event.preventDefault();
        }}
        onDrop={(event) => {
          const file = event.defaultPrevented ? undefined : event.dataTransfer.files[0];
          const path = file === undefined ? null : (bridge()?.pathOf(file) ?? null);
          const action = path === null ? undefined : dropTarget(actions, path);
          if (path !== null && action !== undefined) {
            event.preventDefault();
            action.drop?.run(path);
          }
          dropped.area.onDrop(event);
        }}
      >
        <div className={`mx-auto w-full max-w-3xl${veil}`}>
          <div data-testid="new-session" className="mx-auto flex w-full max-w-3xl flex-col gap-4 p-6 empty:hidden">
            {options}
            {!phone && prompt}
          </div>
          <div data-testid="summary-area" className="mx-auto flex w-full max-w-3xl flex-col gap-2 px-6 pb-6">
            {summary}
          </div>
        </div>
      </div>
      {phone && <div className="prompt-dock form-dock">{prompt}</div>}
    </div>
  );
}
