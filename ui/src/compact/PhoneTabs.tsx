import type { Tab, TabsState } from '@harness/protocol/tabs';
import { Icon } from '../icons.tsx';
import type { TabLabel, TabMarks } from '../TabStrip.tsx';

export function PhoneTabs({ state, labelOf, stateOf, onActivate, onClose, onNew }: { state: TabsState; labelOf(tab: Tab): TabLabel; stateOf(tab: Tab): TabMarks; onActivate(id: string): void; onClose(id: string): void; onNew(): void }) {
  return (
    <section data-testid="phone-tabs" aria-label="Tabs" className="pane flex flex-none flex-col gap-0.5 p-1.5">
      <div className="flex items-center pl-2">
        <h2 className="type-module-title min-w-0 flex-1 text-faint">Tabs</h2>
        <button type="button" data-opens-view aria-label="New Tab" title="New Tab" onClick={onNew} className="btn btn-plain phone-hit w-[34px] flex-none px-0">
          <Icon name="plus" />
        </button>
      </div>
      {state.tabs.map((tab) => {
        const label = labelOf(tab);
        const marks = stateOf(tab);
        const active = tab.id === state.active;
        return (
          <div key={tab.id} className={`flex items-center rounded-[3px] ${active ? 'bg-tint shadow-[inset_2px_0_0_var(--acc)]' : ''}`}>
            <button type="button" data-opens-view aria-current={active ? 'page' : undefined} onClick={() => onActivate(tab.id)} className="phone-hit flex min-h-[34px] min-w-0 flex-1 items-center gap-2 px-2 text-left">
              <span className="flex w-3 flex-none justify-center">{marks.dot}</span>
              <span className="flex min-w-0 flex-1 flex-col leading-[1.35]">
                {label.project !== null && <span className="truncate font-mono text-[10px] text-faint">{label.project}</span>}
                <span className={`truncate ${active ? 'text-text' : 'text-muted'}`}>{label.name}</span>
              </span>
              <span className="flex flex-none items-center gap-1">{marks.icons}</span>
            </button>
            {tab.locked !== true && state.tabs.length > 1 && (
              <button type="button" aria-label={`Close ${label.name}`} title="Close the Tab" onClick={() => onClose(tab.id)} className="btn btn-plain phone-hit w-[34px] flex-none px-0">
                <Icon name="x" />
              </button>
            )}
          </div>
        );
      })}
    </section>
  );
}
