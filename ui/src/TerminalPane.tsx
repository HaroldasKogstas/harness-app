import { useCallback, useEffect, useRef, useState, type ComponentType, type RefObject } from 'react';
import type { Shell } from '@harness/protocol/settings';
import { shellNames, type TerminalView } from '@harness/protocol/terminals';
import type { KeyHandlers } from './keys.tsx';
import type { TerminalOutputs } from './terminalOutputs.ts';
import { XtermView, type XtermProps } from './XtermView.tsx';
import { chatHeightRoom, ResizeEdge, sizeIn, terminalLimits } from './resize.tsx';
import { menuKeys, typeAhead, useDismiss } from './SessionMenu.tsx';
import { useCloseOnLeave, useInside } from './float.ts';
import { Zoomed } from './zoom.tsx';
import { useAnswerWait, Wait } from './Wait.tsx';

export const terminalStartMs = 15_000;

export type TerminalPaneProps = {
  terminals: readonly TerminalView[];
  height: number | null;
  fill: boolean;
  outputs: TerminalOutputs;
  focus: number;
  show?: { id: string; n: number } | null;
  onNew(shell?: Shell): void;
  onClose(id: string): void;
  onInput(id: string, data: string): void;
  onResize(id: string, cols: number, rows: number): void;
  onTitle(id: string, title: string): void;
  onWake(id: string, cols: number, rows: number): void;
  onAddToPrompt(text: string): void;
  onHeight(height: number | null): void;
  onFill(fill: boolean): void;
  onHide(): void;
  View?: ComponentType<XtermProps>;
};

const shells = Object.keys(shellNames) as Shell[];

function ShellMenu({ opener, onPick, onClose }: { opener: RefObject<HTMLElement | null>; onPick(shell: Shell): void; onClose(): void }) {
  const { box, ref } = useDismiss(onClose, { opener, keys: menuKeys });
  useInside(box);
  useCloseOnLeave(box, onClose);
  return (
    <div ref={ref} role="menu" aria-label="Shells" onKeyDown={typeAhead} className="absolute bottom-full left-0 z-10 flex min-w-[180px] flex-col overflow-y-auto rounded-[3px] border border-line2 bg-raised py-1">
      {shells.map((shell) => (
        <button
          key={shell}
          type="button"
          role="menuitem"
          onClick={() => {
            onClose();
            onPick(shell);
          }}
          className="px-3 py-1 text-left outline-none hover:bg-tint focus:bg-tint"
        >
          {shellNames[shell]}
        </button>
      ))}
    </div>
  );
}

export function TerminalPane({ terminals, height, fill, outputs, focus, show = null, onNew, onClose, onInput, onResize, onTitle, onWake, onAddToPrompt, onHeight, onFill, onHide, View = XtermView }: TerminalPaneProps) {
  const [active, setActive] = useState<string | null>(terminals.at(-1)?.id ?? null);
  const [menu, setMenu] = useState(false);
  const shellButton = useRef<HTMLButtonElement>(null);
  const closeMenu = useCallback(() => setMenu(false), []);
  const [clicks, setClicks] = useState(0);
  const [dragHeight, setDragHeight] = useState<number | null>(null);
  const known = useRef(new Set(terminals.map((terminal) => terminal.id)));
  const wait = useAnswerWait(terminals.length, terminalStartMs);
  useEffect(() => {
    if (terminals.length === 0) wait.start();
  }, []);
  const start = (shell?: Shell): void => {
    wait.start();
    if (shell === undefined) onNew();
    else onNew(shell);
  };

  useEffect(() => {
    const added = terminals.find((terminal) => !known.current.has(terminal.id));
    known.current = new Set(terminals.map((terminal) => terminal.id));
    if (added !== undefined) setActive(added.id);
    else if (!terminals.some((terminal) => terminal.id === active)) setActive(terminals.at(-1)?.id ?? null);
  }, [terminals, active]);

  useEffect(() => {
    if (show !== null && terminals.some((terminal) => terminal.id === show.id)) setActive(show.id);
  }, [show?.n]);

  const shown = terminals.find((terminal) => terminal.id === active) ?? terminals.at(-1);
  const size = dragHeight ?? sizeIn(terminalLimits, height);

  const handlers: KeyHandlers = {
    'terminal.hide': () => onHide(),
    'terminal.new': () => start(),
    'terminal.close': () => {
      if (shown !== undefined) onClose(shown.id);
    },
  };

  return (
    <section data-testid="terminal-pane" aria-label="Terminal pane" className={`flex flex-col border-t border-line ${fill ? 'min-h-0 flex-1' : 'flex-none'}`} style={fill ? undefined : { height: size }}>
      {!fill && <ResizeEdge testId="terminal-pane-edge" label="Terminal pane height" side="top" size={size} limits={terminalLimits} room={chatHeightRoom} onDrag={setDragHeight} onSize={onHeight} className="h-1 flex-none hover:bg-acc" />}
      <Zoomed panel="terminal" className="flex min-h-0 flex-1 flex-col">
        <header className="flex h-8 flex-none items-center gap-1 px-2 text-[12.5px] text-muted">
          <div role="tablist" aria-label="Terminals" className="flex min-w-0 items-center gap-1 overflow-x-auto">
            {terminals.map((terminal) => (
              <span key={terminal.id} className={`flex items-center rounded-[3px] ${terminal.id === shown?.id ? 'bg-raised text-text' : ''}`}>
                <button type="button" role="tab" aria-selected={terminal.id === shown?.id} title={terminal.folder} onClick={() => {
                    setActive(terminal.id);
                    setClicks(clicks + 1);
                  }} className="max-w-[220px] truncate px-2 py-0.5">
                  {terminal.name}
                </button>
                <button type="button" aria-label={`Close ${terminal.name}`} onClick={() => onClose(terminal.id)} className="px-1 hover:text-text">
                  ×
                </button>
              </span>
            ))}
          </div>
          <button type="button" aria-label="New Terminal" onClick={() => start()} className="px-1.5 hover:text-text">
            +
          </button>
          <span className="relative">
            <button ref={shellButton} type="button" aria-label="New Terminal with a shell" aria-expanded={menu} onClick={() => setMenu(!menu)} className="px-1 hover:text-text">
              ▾
            </button>
            {menu && <ShellMenu opener={shellButton} onPick={(shell) => start(shell)} onClose={closeMenu} />}
          </span>
          <span className="ml-auto flex items-center gap-1">
            {shown?.link !== undefined && (
              <button type="button" className="btn btn-secondary h-6" title={shown.link} onClick={() => window.open(shown.link, '_blank')}>
                Open the sign-in page
              </button>
            )}
            <button type="button" aria-label={fill ? 'Restore the terminal pane' : 'Fill the chat column'} aria-pressed={fill} onClick={() => onFill(!fill)} className="px-1.5 hover:text-text">
              {fill ? '▭' : '□'}
            </button>
            <button type="button" aria-label="Hide the terminal pane" onClick={onHide} className="px-1.5 hover:text-text">
              ⌄
            </button>
          </span>
        </header>
        <div className="relative flex min-h-0 flex-1 flex-col">
          {wait.busy && <Wait text="Starting the Terminal…" className="absolute top-1.5 right-3 z-10 rounded-[3px] bg-raised px-2 text-[12.5px]" />}
          {wait.late && (
            <p role="alert" className="flex-none px-3 py-1 text-[12.5px] text-red">
              The Terminal did not start. Click + to try again.
            </p>
          )}
          {terminals.map((terminal) => (
            <View
              key={terminal.id}
              id={terminal.id}
              outputs={outputs}
              shown={terminal.id === shown?.id}
              asleep={terminal.asleep}
              focus={focus + clicks}
              handlers={handlers}
              onInput={(data) => onInput(terminal.id, data)}
              onResize={(cols, rows) => onResize(terminal.id, cols, rows)}
              onTitle={(title) => onTitle(terminal.id, title)}
              onWake={(cols, rows) => onWake(terminal.id, cols, rows)}
              onAddToPrompt={onAddToPrompt}
            />
          ))}
          {shown?.code != null && (
            <p role="status" className="flex-none px-3 py-1 text-[12.5px] text-red">
              The program ended with code {shown.code}.
            </p>
          )}
        </div>
      </Zoomed>
    </section>
  );
}
