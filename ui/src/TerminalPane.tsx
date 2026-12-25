import { useCallback, useEffect, useLayoutEffect, useRef, useState, type ComponentType, type RefObject } from 'react';
import type { Shell } from '@harness/protocol/settings';
import { shellNames, type TerminalView } from '@harness/protocol/terminals';
import type { KeyHandlers } from './keys.tsx';
import type { TerminalOutputs } from './terminalOutputs.ts';
import { holdKeys } from './typeAhead.ts';
import { XtermView, type XtermProps } from './XtermView.tsx';
import { chatHeightRoom, ResizeEdge, sizeIn, terminalLimits } from './resize.tsx';
import { menuKeys, typeAhead, useDismiss } from './SessionMenu.tsx';
import { useCloseOnLeave } from './float.ts';
import { Zoomed } from './zoom.tsx';
import { useAnswerWait, Wait } from './Wait.tsx';
import { Icon } from './icons.tsx';
import { PhoneActions, PhoneLayer, PhoneMenu, PhoneTitle } from './compact/screen.tsx';

export const terminalStartMs = 15_000;

export type TerminalPaneProps = {
  terminals: readonly TerminalView[];
  height: number | null;
  fill: boolean;
  layer?: boolean;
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

const menuGap = 4;

const headButton = 'grid size-6 flex-none place-items-center rounded-[3px] text-faint hover:bg-hover hover:text-text aria-expanded:bg-hover aria-expanded:text-text';

export function programOf(name: string): string {
  const title = name.trim();
  const [, program, command] = /^[A-Za-z]:\\.*?([^\\]+)\.exe(?: +- +(.+))?$/i.exec(title) ?? [];
  if (program !== undefined) return command === undefined ? program : `${program} · ${command.replace(/ +/g, ' ')}`;
  const folder = /^(?:MINGW|MSYS|UCRT|CLANG)\w*:(.+)$/.exec(title)?.[1];
  return folder === undefined ? name : `bash · ${folder.split('/').findLast((part) => part !== '') ?? folder}`;
}

export function countedNames(names: readonly string[]): string[] {
  const seen = new Map<string, number>();
  return names.map((name) => {
    const count = (seen.get(name) ?? 0) + 1;
    seen.set(name, count);
    return count === 1 ? name : `${name} ${count}`;
  });
}

function ShellMenu({ opener, onPick, onClose }: { opener: RefObject<HTMLElement | null>; onPick(shell: Shell): void; onClose(): void }) {
  const { box, ref } = useDismiss(onClose, { opener, keys: menuKeys });
  useCloseOnLeave(box, onClose);
  useLayoutEffect(() => {
    const from = opener.current?.getBoundingClientRect();
    if (box.current === null || from === undefined) return;
    const { width, height } = box.current.getBoundingClientRect();
    const above = from.top - menuGap - height;
    box.current.style.left = `${Math.max(menuGap, Math.min(from.left, window.innerWidth - menuGap - width))}px`;
    box.current.style.top = `${above < menuGap ? from.bottom + menuGap : above}px`;
  }, [box, opener]);
  return (
    <div ref={ref} role="menu" aria-label="Shells" onKeyDown={typeAhead} className="unzoom fixed z-50 flex min-w-[180px] flex-col rounded-[3px] border border-line2 bg-raised p-1 text-base shadow-[var(--shadow-float)]">
      {shells.map((shell) => (
        <button
          key={shell}
          type="button"
          role="menuitem"
          onClick={() => {
            onClose();
            onPick(shell);
          }}
          className="flex h-7 flex-none items-center rounded-[3px] px-2 text-left text-text outline-none hover:bg-hover focus:bg-hover"
        >
          {shellNames[shell]}
        </button>
      ))}
    </div>
  );
}

export function TerminalPane({ terminals, height, fill, layer = false, outputs, focus, show = null, onNew, onClose, onInput, onResize, onTitle, onWake, onAddToPrompt, onHeight, onFill, onHide, View = XtermView }: TerminalPaneProps) {
  const [active, setActive] = useState<string | null>(terminals.at(-1)?.id ?? null);
  const [menu, setMenu] = useState(false);
  const shellButton = useRef<HTMLButtonElement>(null);
  const closeMenu = useCallback(() => setMenu(false), []);
  const [clicks, setClicks] = useState(0);
  const [dragHeight, setDragHeight] = useState<number | null>(null);
  const ids = terminals.map((terminal) => terminal.id);
  const [known, setKnown] = useState<readonly string[]>(ids);
  if (ids.join(' ') !== known.join(' ')) {
    setKnown(ids);
    const added = terminals.find((terminal) => !known.includes(terminal.id));
    if (added !== undefined) setActive(added.id);
  }
  const wait = useAnswerWait(ids.join(' '), terminalStartMs);
  useEffect(() => {
    if (terminals.length === 0) wait.start();
  }, []);
  const start = (shell?: Shell): void => {
    wait.start();
    holdKeys(undefined, true);
    if (shell === undefined) onNew();
    else onNew(shell);
  };
  const startAgain = (id: string, shell: Shell): void => {
    start(shell);
    onClose(id);
  };
  const closeOne = (id: string): void => {
    onClose(id);
    if (id !== shown?.id) focusScreen();
  };

  useEffect(() => {
    if (!terminals.some((terminal) => terminal.id === active)) setActive(terminals.at(-1)?.id ?? null);
  }, [terminals, active]);

  useEffect(() => {
    if (show !== null && terminals.some((terminal) => terminal.id === show.id)) setActive(show.id);
  }, [show?.n]);

  const shown = terminals.find((terminal) => terminal.id === active) ?? terminals.at(-1);
  const names = countedNames(terminals.map((terminal) => programOf(terminal.name)));
  const strip = useRef<HTMLDivElement>(null);
  const named = names.join('\n');
  const chips = useRef<HTMLElement>(null);
  useLayoutEffect(() => {
    const tab = (chips.current ?? strip.current)?.querySelector('[aria-selected="true"]');
    (layer ? tab : tab?.parentElement)?.scrollIntoView?.({ block: 'nearest', inline: 'nearest' });
  }, [shown?.id, named, layer]);
  const focusScreen = (): void => setClicks((count) => count + 1);
  const shell = shown === undefined || shown.shell === 'cli' ? undefined : shown.shell;
  const size = dragHeight ?? sizeIn(terminalLimits, height);
  const pane = useRef<HTMLElement>(null);

  const handlers: KeyHandlers = {
    'terminal.hide': () => onHide(),
    'terminal.close': () => {
      if (shown !== undefined) onClose(shown.id);
    },
  };

  const signIn = shown?.link !== undefined && (
    <button type="button" className={`btn btn-secondary ${layer ? '' : 'h-6'}`} title={shown.link} onClick={() => window.open(shown.link, '_blank')}>
      Open the sign-in page
    </button>
  );

  return (
    <section ref={pane} data-testid="terminal-pane" aria-label="Terminal pane" className={layer ? 'phone-layer' : `flex min-h-0 flex-col border-t border-line ${fill ? 'flex-1' : 'flex-initial'}`} style={fill ? undefined : { height: size }}>
      {layer && (
        <PhoneLayer>
          <PhoneTitle title="Terminal" sub={shown === undefined ? null : (names[terminals.indexOf(shown)] ?? null)} back={onHide} />
          <PhoneActions>
            <button type="button" aria-label="New Terminal" onClick={() => start()}>
              <Icon name="plus" />
            </button>
          </PhoneActions>
          <PhoneMenu items={[...shells.map((shell) => ({ id: `new-${shell}`, label: `New ${shellNames[shell]}`, run: () => start(shell) })), ...(shown === undefined ? [] : [{ id: 'close', label: 'Close this Terminal', run: () => onClose(shown.id) }])]} />
        </PhoneLayer>
      )}
      {!fill && <ResizeEdge testId="terminal-pane-edge" label="Terminal pane height" side="top" size={size} shown={() => Math.min(size, pane.current?.offsetHeight || size)} limits={terminalLimits} room={chatHeightRoom} onDrag={setDragHeight} onSize={onHeight} className="h-1 flex-none hover:bg-acc" />}
      <Zoomed panel="terminal" className="flex min-h-0 flex-1 flex-col">
        {layer && (terminals.length > 1 || signIn !== false) && (
          <header ref={chips} className="terminal-chips">
            {terminals.length > 1 && (
              <div role="tablist" aria-label="Terminals" className="contents">
                {terminals.map((terminal, index) => (
                  <button key={terminal.id} type="button" role="tab" aria-selected={terminal.id === shown?.id} onClick={() => setActive(terminal.id)} className="terminal-chip">
                    {names[index]}
                  </button>
                ))}
              </div>
            )}
            {signIn}
          </header>
        )}
        <header hidden={layer} className="flex h-9 flex-none items-center gap-1 px-2 text-base text-muted">
          <div
            ref={strip}
            role="tablist"
            aria-label="Terminals"
            onWheel={(event) => {
              if (event.deltaX === 0) event.currentTarget.scrollLeft += event.deltaY;
            }}
            className="flex min-w-0 items-center gap-1 overflow-x-auto [scrollbar-width:none]"
          >
            {terminals.map((terminal, index) => (
              <span key={terminal.id} onMouseDown={(event) => event.button === 1 && event.preventDefault()} onAuxClick={(event) => event.button === 1 && closeOne(terminal.id)} className={`flex h-6 flex-none items-center rounded-[3px] ${terminal.id === shown?.id ? 'bg-raised text-text' : 'hover:bg-hover hover:text-text'}`}>
                <button
                  type="button"
                  role="tab"
                  aria-selected={terminal.id === shown?.id}
                  title={`${terminal.name}\n${terminal.folder}${terminal.code === null ? '' : `\nEnded with code ${terminal.code}`}`}
                  onClick={() => {
                    setActive(terminal.id);
                    focusScreen();
                  }}
                  className={`h-6 max-w-[220px] truncate pr-1 pl-2 text-sm ${terminal.code === null ? '' : 'text-red'}`}
                >
                  {names[index]}
                </button>
                <button type="button" aria-label={`Close ${names[index]}`} title={terminal.id === shown?.id ? 'Close the Terminal (Ctrl+F4)' : 'Close the Terminal'} onClick={() => closeOne(terminal.id)} className={headButton}>
                  <Icon name="x" className="size-3" />
                </button>
              </span>
            ))}
          </div>
          <button type="button" aria-label="New Terminal" title="New Terminal" onClick={(event) => event.detail < 2 && start()} className={headButton}>
            <Icon name="plus" className="size-3.5" />
          </button>
          <span className="flex flex-none">
            <button ref={shellButton} type="button" aria-label="New Terminal with a shell" title="New Terminal with another shell" aria-expanded={menu} onClick={() => setMenu(!menu)} className={headButton}>
              <Icon name="down" className="size-3.5" />
            </button>
            {menu && <ShellMenu opener={shellButton} onPick={(shell) => start(shell)} onClose={closeMenu} />}
          </span>
          <span className="ml-auto flex flex-none items-center gap-1">
            {signIn}
            <button type="button" aria-label={fill ? 'Restore the terminal pane' : 'Fill the chat column'} title={fill ? 'Show the chat again' : 'Fill the chat column'} aria-pressed={fill} onClick={() => {
                onFill(!fill);
                focusScreen();
              }} className={headButton}>
              <Icon name="down" className={`size-3.5 ${fill ? '' : 'rotate-180'}`} />
            </button>
            <button type="button" aria-label="Hide the terminal pane" title="Hide the terminal pane (Ctrl+`)" onClick={onHide} className={headButton}>
              <Icon name="minus" className="size-3.5" />
            </button>
          </span>
        </header>
        <div className="relative flex min-h-0 flex-1 flex-col">
          {wait.busy && <Wait text="Starting the Terminal…" className="absolute top-1.5 right-3 z-10 rounded-[3px] bg-raised px-2 text-base" />}
          {wait.late && (
            <p role="alert" className="flex-none px-3 py-1 text-base text-red">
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
            <div data-testid="terminal-ended" className="flex flex-none items-center gap-2 border-t border-line px-3 py-1.5 text-base">
              <p role="status" className="min-w-0 flex-1 text-red">
                The program ended with code {shown.code}.
              </p>
              {shell !== undefined && (
                <button type="button" onClick={() => startAgain(shown.id, shell)} className={`btn btn-secondary ${layer ? '' : 'h-6'}`}>
                  Start again
                </button>
              )}
              <button type="button" onClick={() => onClose(shown.id)} className={`btn btn-plain ${layer ? '' : 'h-6'}`}>
                Close
              </button>
            </div>
          )}
        </div>
      </Zoomed>
    </section>
  );
}
