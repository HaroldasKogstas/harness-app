import type { ReactNode } from 'react';
import type { NewSessionActionSpec } from '@harness/extension-api';
import { bridge } from './bridge.ts';
import { GlyphWater } from './GlyphWater.tsx';

export function dropTarget(actions: readonly NewSessionActionSpec[], file: string): NewSessionActionSpec | undefined {
  const name = file.toLowerCase();
  return actions.find((action) => action.drop?.extensions.some((extension) => name.endsWith(extension.toLowerCase())) === true);
}

export function NewSessionPage({ options, box, summary, actions = [], water = false }: { options?: ReactNode; box?: ReactNode; summary?: ReactNode; actions?: readonly NewSessionActionSpec[]; water?: boolean }) {
  const droppable = actions.some((action) => action.drop !== undefined);
  const veil = water ? ' water-veil' : '';
  return (
    <div className="relative flex min-h-0 flex-1 flex-col">
      {water && <GlyphWater />}
      <div
        data-testid="new-session-page"
        className="relative min-h-0 flex-1 overflow-y-auto"
        {...(droppable
          ? {
              onDragOver: (event: { preventDefault(): void; dataTransfer: DataTransfer }) => {
                if (event.dataTransfer.types.includes('Files')) event.preventDefault();
              },
              onDrop: (event: { preventDefault(): void; dataTransfer: DataTransfer }) => {
                const file = event.dataTransfer.files[0];
                const path = file === undefined ? null : (bridge()?.pathOf(file) ?? null);
                const action = path === null ? undefined : dropTarget(actions, path);
                if (path === null || action === undefined) return;
                event.preventDefault();
                action.drop?.run(path);
              },
            }
          : {})}
      >
        <div className={`mx-auto w-full max-w-3xl${veil}`}>
          <div data-testid="new-session" className="mx-auto flex w-full max-w-3xl flex-col gap-4 p-6 empty:hidden">
            {options}
            {box}
            {actions.length > 0 && (
              <div role="group" aria-label="New Session actions" className="flex gap-1.5">
                {actions.map((action) => (
                  <button key={action.id} type="button" className="btn btn-secondary" onClick={() => action.run()}>
                    {action.title}
                  </button>
                ))}
              </div>
            )}
          </div>
          <div data-testid="summary-area" className="mx-auto flex w-full max-w-3xl flex-col gap-2 px-6 pb-6">
            {summary}
          </div>
        </div>
      </div>
    </div>
  );
}
