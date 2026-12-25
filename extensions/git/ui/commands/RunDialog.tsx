import { useState } from 'react';
import type { GitOperationView, z } from '@harness/extension-api';
import type { CustomCommand } from '../../shared.ts';
import type { GitUi, RegionProps } from '../Page.tsx';
import { BranchPicker } from '../dialog/parts.tsx';

type Command = z.infer<typeof CustomCommand>;

export const anyFile = { filters: [{ name: 'All files', extensions: ['*'] }] };

export function RunDialog({ region, command, onRun, onClose }: { region: RegionProps; command: Command; onRun(values: Record<string, string>): Promise<unknown>; onClose(): void }) {
  const { api, page } = region;
  const [values, setValues] = useState<Record<string, string>>(() => Object.fromEntries(command.controls.map((control) => [control.name, control.kind === 'check' ? '' : control.value])));
  const [error, setError] = useState<string | null>(null);
  const set = (name: string, value: string): void => setValues((current) => ({ ...current, [name]: value }));
  const run = async (): Promise<void> => {
    setError(null);
    try {
      await onRun(values);
      onClose();
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : String(failure));
    }
  };
  return (
    <api.Dialog
      title={command.name.split('/').pop() ?? command.name}
      onClose={onClose}
      footer={
        <>
          <button type="button" className="btn btn-secondary" onClick={onClose}>
            Cancel
          </button>
          <api.BusyButton className="btn btn-primary" busyText={`${command.name}…`} onClick={run}>
            Run
          </api.BusyButton>
        </>
      }
    >
      {command.controls.map((control) => {
        const id = `git-command-${control.name}`;
        const label = control.label === '' ? control.name : control.label;
        if (control.kind === 'check')
          return (
            <api.Checkbox key={control.name} checked={values[control.name] !== ''} onChange={(on) => set(control.name, on ? control.value || 'true' : '')}>
              {label}
            </api.Checkbox>
          );
        if (control.kind === 'branch')
          return page.repo === null ? null : <BranchPicker key={control.name} api={api} repo={page.repo} label={label} value={values[control.name] || null} onChange={(name) => set(control.name, name)} />;
        return (
          <div key={control.name} className="flex flex-col gap-1">
            <label htmlFor={id} className="text-muted">
              {label}
            </label>
            <div className="flex gap-2">
              <input id={id} className="field h-7 min-w-0 flex-1" value={values[control.name] ?? ''} onChange={(event) => set(control.name, event.target.value)} />
              {control.kind === 'file' && api.opensPaths() && (
                <button type="button" className="btn btn-secondary h-7" onClick={() => void api.openDialog(anyFile).then((file) => file !== null && set(control.name, file))}>
                  Browse…
                </button>
              )}
            </div>
          </div>
        );
      })}
      {error !== null && (
        <p role="alert" className="text-red">
          {error}
        </p>
      )}
    </api.Dialog>
  );
}

export function OutputDialog({ api, view, onClose }: { api: GitUi; view: GitOperationView; onClose(): void }) {
  return (
    <api.Dialog
      title={`Output: ${view.title}`}
      wide
      onClose={onClose}
      footer={
        <button type="button" className="btn btn-secondary" onClick={onClose}>
          Close
        </button>
      }
    >
      <code className="block truncate rounded-[3px] bg-well px-2 py-1 font-mono text-xs text-muted">$ {view.command}</code>
      <pre className="max-h-[50vh] overflow-auto whitespace-pre-wrap rounded-[3px] bg-well p-2 font-mono text-xs">{view.output.trimEnd() || 'No output.'}</pre>
      <p className={view.state === 'done' ? 'text-muted' : 'text-red'}>{view.state === 'done' ? `It ended with code ${view.code ?? 0}.` : view.state === 'canceled' ? 'It was canceled.' : `It failed with code ${view.code ?? 'unknown'}.`}</p>
    </api.Dialog>
  );
}
