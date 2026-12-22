import { useEffect, useRef, type ComponentType } from 'react';
import type { Shell } from '@harness/protocol/settings';
import { shellNames, type TerminalView } from '@harness/protocol/terminals';
import type { KeyHandlers } from './keys.tsx';
import { useDismiss } from './SessionMenu.tsx';
import type { TerminalOutputs } from './terminalOutputs.ts';
import { XtermView, type XtermProps } from './XtermView.tsx';
import { Zoomed } from './zoom.tsx';
import { BusyButton, useAnswerWait, Wait } from './Wait.tsx';

export const shellStartMs = 15_000;

export function CommandBox({ command, shell, recent, onCommand, onRun: run, onRemove }: { command: string; shell: Shell; recent: readonly string[]; onCommand(command: string): void; onRun(command: string): void; onRemove(command: string): void }) {
  const wait = useAnswerWait(null, shellStartMs);
  const onRun = (line: string): void => {
    if (wait.busy) return;
    wait.start();
    run(line);
  };
  return (
    <div className="flex flex-col gap-2">
      <div data-testid="command-box" data-filled={command.trim() === '' ? undefined : ''} className="prompt-frame relative flex items-center gap-2 rounded-[3px] py-2 pr-2 pl-3">
        <span aria-hidden="true" className="prompt-glow" />
        <span aria-hidden="true" className="prompt-ring" />
        <span aria-hidden="true" className="font-mono text-[14px] font-bold text-acc">
          &gt;
        </span>
        <input
          aria-label="Command line"
          value={command}
          placeholder="A command line. Leave it empty for a plain shell."
          spellCheck={false}
          autoFocus
          onChange={(event) => onCommand(event.target.value)}
          onKeyDown={(event) => {
            if (event.key !== 'Enter' || event.shiftKey || event.ctrlKey || event.altKey || event.nativeEvent.isComposing) return;
            event.preventDefault();
            onRun(command);
          }}
          className="min-h-[44px] min-w-0 flex-1 bg-transparent font-mono text-[13px] text-text outline-none placeholder:text-faint"
        />
        <span data-testid="command-shell" className="flex-none font-mono text-[11.5px] text-faint">
          {shellNames[shell]}
        </span>
        <BusyButton busy={wait.busy} busyText="Starting…" onClick={() => onRun(command)} className="btn btn-primary">
          Run
        </BusyButton>
      </div>
      {wait.late && (
        <p role="alert" className="text-[12.5px] text-red">
          The Terminal Tab did not open. Try again.
        </p>
      )}
      {recent.length > 0 && (
        <ul aria-label="Recent commands" className="flex flex-wrap gap-1.5">
          {recent.map((line) => (
            <li key={line} className="chip gap-0 px-0 font-mono">
              <button type="button" title={line} onClick={() => onRun(line)} className="h-full max-w-[360px] truncate pr-1.5 pl-2.5 hover:text-text">
                {line}
              </button>
              <button type="button" aria-label={`Remove ${line}`} onClick={() => onRemove(line)} className="h-full pr-2 pl-1 text-faint hover:text-text">
                ×
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

export type TerminalTabProps = {
  terminal: TerminalView | undefined;
  command: string;
  windowsEnd?: boolean;
  outputs: TerminalOutputs;
  onOpen(): void;
  onRunAgain(): void;
  onClose(): void;
  onInput(id: string, data: string): void;
  onResize(id: string, cols: number, rows: number): void;
  onWake(id: string, cols: number, rows: number): void;
  View?: ComponentType<XtermProps>;
};

export function TerminalTab({ terminal, command, windowsEnd = false, outputs, onOpen, onRunAgain, onClose, onInput, onResize, onWake, View = XtermView }: TerminalTabProps) {
  const missing = terminal === undefined;
  const wait = useAnswerWait(terminal === undefined ? null : `${terminal.id}|${terminal.line ?? ''}|${terminal.code ?? ''}`, shellStartMs);
  const open = useRef(onOpen);
  open.current = onOpen;
  useEffect(() => {
    if (!missing) return;
    wait.start();
    open.current();
  }, [missing]);
  const runAgain = (): void => {
    wait.start();
    onRunAgain();
  };
  const ended = terminal?.code != null;
  const again = command !== '' && (missing || terminal.line === undefined);
  const handlers: KeyHandlers = { 'terminal.close': () => onClose(), 'terminal.hide': () => {} };
  return (
    <section data-testid="terminal-tab" aria-label="Terminal Tab" className="flex min-h-0 flex-1 flex-col">
      <Zoomed panel="terminal" className="flex min-h-0 flex-1 flex-col">
        {wait.busy && (
          <div className="relative h-0">
            <Wait text={command === '' ? 'Starting the shell…' : 'Starting the shell and the command…'} className="absolute top-1.5 right-3 z-10 rounded-[3px] bg-raised px-2 text-[12.5px]" />
          </div>
        )}
        {wait.late && (
          <p role="alert" className="flex-none border-b border-line px-3 py-1 text-[12.5px] text-red">
            The shell did not start. Click {command === '' ? 'Start the shell again' : 'Run again'} to try again.
          </p>
        )}
        {(again || ended || wait.late) && (
          <div role="status" data-testid="run-again" className="flex flex-none items-center gap-3 border-b border-line bg-tint px-3 py-1.5 text-[12.5px] text-acc2">
            <BusyButton busy={wait.busy} onClick={runAgain} className="btn btn-secondary h-7 px-3 text-text">
              {command === '' ? 'Start the shell again' : 'Run again'}
            </BusyButton>
            {command !== '' && <code className="min-w-0 truncate font-mono text-[12px] text-text">{command}</code>}
            <span className="ml-auto flex-none text-muted">{ended ? `The program ended with code ${terminal?.code}.` : 'The command does not run again by itself.'}</span>
          </div>
        )}
        {windowsEnd && (
          <p role="note" data-testid="windows-end" className="flex-none border-b border-line px-3 py-1 text-[12px] text-muted">
            Programs that this Terminal starts end with it until the next Full restart of the Harness.
          </p>
        )}
        {terminal !== undefined && (
          <View
            key={terminal.id}
            id={terminal.id}
            outputs={outputs}
            shown
            asleep={terminal.asleep}
            focus={0}
            handlers={handlers}
            onInput={(data) => onInput(terminal.id, data)}
            onResize={(cols, rows) => onResize(terminal.id, cols, rows)}
            onTitle={() => {}}
            onWake={(cols, rows) => onWake(terminal.id, cols, rows)}
          />
        )}
      </Zoomed>
    </section>
  );
}

export function CloseTerminalTab({ windowsEnd = false, onClose, onCancel }: { windowsEnd?: boolean; onClose(): void; onCancel(): void }) {
  const { ref } = useDismiss(onCancel, { modal: true });
  return (
    <div className="no-drag fixed inset-0 z-50 grid place-items-center bg-field">
      <div ref={ref} role="dialog" aria-modal="true" aria-label="Close the Terminal Tab" className="pane flex w-[460px] flex-col gap-3 p-4 text-[13px]">
        <p>{windowsEnd ? 'A program runs in this Terminal. Close the Tab and end the shell and all programs that it started?' : 'A program runs in this Terminal. Close the Tab? This ends the shell and the programs that run in it. Programs with their own window keep running.'}</p>
        <div className="flex justify-end gap-2">
          <button type="button" onClick={onCancel} className="btn btn-secondary">
            Cancel
          </button>
          <button type="button" autoFocus onClick={onClose} className="btn btn-primary">
            Close the Tab
          </button>
        </div>
      </div>
    </div>
  );
}
