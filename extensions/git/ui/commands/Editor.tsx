import { useState, type ReactNode } from 'react';
import type { z } from '@harness/extension-api';
import { valueHelp, valueNames, type CommandControl, type CustomCommand } from '../../shared.ts';
import type { RegionProps } from '../Page.tsx';
import { confirm } from '../confirm.tsx';
import { plans4 } from '../dialog/plans.ts';
import { describeCommand, openCommandEditor } from './actions.tsx';
import { anyFile } from './RunDialog.tsx';

type Command = z.infer<typeof CustomCommand>;
type Control = z.infer<typeof CommandControl>;

const targets = [
  { value: 'repo', label: 'The repository' },
  { value: 'commit', label: 'A commit' },
  { value: 'branch', label: 'A branch' },
  { value: 'tag', label: 'A tag' },
  { value: 'file', label: 'A file' },
  { value: 'submodule', label: 'A submodule' },
] as const;

const scopes = [
  { value: 'all', label: 'All repositories' },
  { value: 'repo', label: 'This repository' },
] as const;

const kinds = [
  ['program', 'A program'],
  ['bash', 'A bash script (Git Bash)'],
  ['url', 'A link in the browser'],
] as const;

const controlKinds = [
  { value: 'text', label: 'Text' },
  { value: 'branch', label: 'Branch' },
  { value: 'file', label: 'File' },
  { value: 'check', label: 'Check box' },
] as const;

const controlName = /^[A-Za-z_][A-Za-z0-9_]*$/;

const fresh = (): Command => ({ id: crypto.randomUUID(), name: '', target: 'commit', scope: 'all', kind: 'program', program: '', args: '', script: '', url: '', controls: [], showOutput: false, refresh: true });

export function problemOf(command: Command): string | null {
  if (command.name.trim() === '') return 'Give the command a name.';
  if (command.kind === 'program' && command.program.trim() === '') return 'Give the program.';
  if (command.kind === 'bash' && command.script.trim() === '') return 'Give the script.';
  if (command.kind === 'url' && !/^https?:\/\//i.test(command.url.trim())) return 'A link starts with http:// or https://.';
  const names = command.controls.map((control) => control.name);
  if (names.some((name) => !controlName.test(name))) return 'A control name has only letters, digits, and _, and it does not start with a digit.';
  if (names.some((name) => (valueNames as readonly string[]).includes(name))) return 'A control name cannot be the name of a value of the page.';
  if (new Set(names).size !== names.length) return 'Two controls have the same name.';
  return null;
}

function Field({ label, id, children }: { label: string; id: string; children: ReactNode }) {
  return (
    <div data-git-field="" className="flex items-center gap-3">
      <label htmlFor={id} className="w-36 flex-none text-muted">
        {label}
      </label>
      {children}
    </div>
  );
}

export function CommandEditor({ region, onClose }: { region: RegionProps; onClose(): void }) {
  const { api, page } = region;
  const repo = page.repo ?? '';
  const data = api.useData('commands', repo);
  const [draft, setDraft] = useState<Command | null>(null);
  const [dragged, setDragged] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const rows = data?.rows ?? [];
  const known = draft !== null && rows.some((row) => row.id === draft.id);
  const patch = (part: Partial<Command>): void => setDraft((current) => (current === null ? current : { ...current, ...part }));
  const patchControl = (index: number, part: Partial<Control>): void => patch({ controls: (draft?.controls ?? []).map((control, at) => (at === index ? { ...control, ...part } : control)) });
  const save = async (): Promise<void> => {
    if (draft === null) return;
    const problem = problemOf(draft);
    setError(problem);
    if (problem !== null) return;
    await api.call('commandSave', { repo, command: { ...draft, name: draft.name.trim() } });
    setDraft(null);
  };
  const remove = async (command: Command): Promise<void> => {
    onClose();
    if (await confirm(plans4.removeCommand(command.name))) await api.call('commandRemove', { repo, id: command.id });
    openCommandEditor(region);
  };
  return (
    <api.Dialog
      title="Custom commands"
      wide
      onClose={onClose}
      footer={
        draft === null ? (
          <button type="button" className="btn btn-secondary" onClick={onClose}>
            Close
          </button>
        ) : (
          <>
            {known && (
              <button type="button" className="btn btn-secondary mr-auto" onClick={() => void remove(draft)}>
                Remove
              </button>
            )}
            <button type="button" className="btn btn-secondary" onClick={() => setDraft(null)}>
              Cancel
            </button>
            <api.BusyButton className="btn btn-primary" busyText="Saving…" onClick={save}>
              Save
            </api.BusyButton>
          </>
        )
      }
    >
      {data === undefined ? (
        <api.Wait text="Reading the custom commands…" />
      ) : draft === null ? (
        <>
          <p className="text-muted">A command shows in the menu of its target. A / in the name makes a submenu. Drag a command to change the order.</p>
          <ul aria-label="Your custom commands" className="flex flex-col rounded-[3px] border border-line">
            {rows.length === 0 && <li className="px-2 py-1.5 text-faint">No custom commands yet</li>}
            {rows.map((row, index) => (
              <li
                key={row.id}
                draggable
                onDragStart={() => setDragged(row.id)}
                onDragOver={(event) => event.preventDefault()}
                onDrop={() => {
                  if (dragged !== null && dragged !== row.id) void api.call('commandMove', { repo, id: dragged, index });
                  setDragged(null);
                }}
                onDoubleClick={() => setDraft(row)}
                className={`flex cursor-grab items-center gap-3 border-b border-line px-2 py-1 last:border-b-0 hover:bg-hover in-data-phone:grid in-data-phone:grid-cols-[auto_1fr_auto] in-data-phone:gap-y-0.5 in-data-phone:px-3 in-data-phone:py-2 ${dragged === row.id ? 'opacity-60' : ''}`}
              >
                <span className="w-56 truncate in-data-phone:col-span-2 in-data-phone:w-auto">{row.name}</span>
                <span className="w-24 flex-none text-sm text-muted in-data-phone:w-auto">{targets.find((target) => target.value === row.target)?.label}</span>
                <span className="w-32 flex-none text-sm text-muted in-data-phone:w-auto">{row.scope === 'all' ? 'All repositories' : 'This repository'}</span>
                <span className="min-w-0 flex-1 truncate font-mono text-xs text-faint in-data-phone:col-span-2">{describeCommand(row)}</span>
                <button type="button" className="btn btn-secondary h-6 in-data-phone:col-start-3 in-data-phone:row-span-3 in-data-phone:row-start-1" onClick={() => setDraft(row)}>
                  Edit
                </button>
              </li>
            ))}
          </ul>
          <div>
            <button type="button" className="btn btn-secondary" onClick={() => setDraft(fresh())}>
              Add a command…
            </button>
          </div>
          {(data?.shared.length ?? 0) > 0 || data?.sharedError != null ? (
            <>
              <h3 className="pt-1 font-semibold">Shared by this repository (.fork/custom-commands.json)</h3>
              {data?.sharedError != null && <p className="text-red">{data.sharedError}</p>}
              <ul aria-label="Shared custom commands" className="flex flex-col rounded-[3px] border border-line">
                {data?.shared.map((row) => (
                  <li key={row.hash} className="flex items-center gap-3 border-b border-line px-2 py-1 last:border-b-0 in-data-phone:block in-data-phone:px-3 in-data-phone:py-2">
                    <span className="w-56 truncate in-data-phone:block in-data-phone:w-auto">{row.name}</span>
                    <span className={`w-40 flex-none text-sm ${row.command === null ? 'text-red' : row.allowed ? 'text-green' : 'text-acc2'}`}>{row.command === null ? 'The page cannot read it' : row.allowed ? 'Allowed' : 'Asks before it runs'}</span>
                    <span className="min-w-0 flex-1 truncate font-mono text-xs text-faint in-data-phone:block">{row.command === null ? '' : describeCommand(row.command)}</span>
                  </li>
                ))}
              </ul>
            </>
          ) : null}
        </>
      ) : (
        <div className="flex flex-col gap-2">
          <Field label="Name" id="git-command-name">
            <input id="git-command-name" className="field h-7 flex-1" placeholder="Build/Debug" value={draft.name} onChange={(event) => patch({ name: event.target.value })} />
          </Field>
          <Field label="Shows in the menu of" id="git-command-target">
            <api.Select id="git-command-target" label="Shows in the menu of" value={draft.target} options={targets} onChange={(target) => patch({ target })} />
          </Field>
          <Field label="For" id="git-command-scope">
            <api.Select id="git-command-scope" label="For" value={draft.scope} options={scopes} onChange={(scope) => patch({ scope })} />
          </Field>
          <fieldset className="flex gap-4 in-data-phone:flex-col in-data-phone:gap-0">
            <legend className="pb-1 text-muted">It runs</legend>
            {kinds.map(([kind, label]) => (
              <api.Radio key={kind} name="git-command-kind" checked={draft.kind === kind} onChange={() => patch({ kind })}>
                {label}
              </api.Radio>
            ))}
          </fieldset>
          {draft.kind === 'program' && (
            <>
              <Field label="Program" id="git-command-program">
                <input id="git-command-program" className="field h-7 flex-1 font-mono" placeholder="C:\Tools\tool.exe" value={draft.program} onChange={(event) => patch({ program: event.target.value })} />
                {api.opensPaths() && (
                  <button type="button" className="btn btn-secondary h-7" onClick={() => void api.openDialog({ filters: [{ name: 'Programs', extensions: ['exe', 'com'] }, ...anyFile.filters] }).then((file) => file !== null && patch({ program: file }))}>
                    Browse…
                  </button>
                )}
              </Field>
              <Field label="Arguments" id="git-command-args">
                <input id="git-command-args" className="field h-7 flex-1 font-mono" placeholder={'"${file}" --line 1'} value={draft.args} onChange={(event) => patch({ args: event.target.value })} />
              </Field>
              <p className="text-sm text-faint">Each argument goes to the program as it is, with no shell. Quotes keep spaces in one argument. An argument that is only a value and that is empty drops.</p>
            </>
          )}
          {draft.kind === 'bash' && (
            <div className="flex flex-col gap-1">
              <label htmlFor="git-command-script" className="text-muted">
                Script
              </label>
              <textarea id="git-command-script" rows={6} className="field font-mono" placeholder={'cd "${repo}" && ./build.sh "${ref:short}"'} value={draft.script} onChange={(event) => patch({ script: event.target.value })} />
              <p className="text-sm text-faint">{'The values are bash variables, so quote them: "${sha}". ${repo:name}, ${ref:short}, and ${file:name} are also ${repo_name}, ${ref_short}, and ${file_name}.'}</p>
            </div>
          )}
          {draft.kind === 'url' && (
            <Field label="Link" id="git-command-url">
              <input id="git-command-url" className="field h-7 flex-1 font-mono" placeholder="https://ci.example.com/commit/${sha}" value={draft.url} onChange={(event) => patch({ url: event.target.value })} />
            </Field>
          )}
          <details className="text-sm">
            <summary className="cursor-default text-muted in-data-phone:min-h-11 in-data-phone:content-center">Values</summary>
            <ul className="mt-1 grid grid-cols-[auto_1fr] gap-x-3 gap-y-0.5">
              {valueNames.map((name) => (
                <li key={name} className="contents">
                  <code className="font-mono">{`\${${name}}`}</code>
                  <span className="text-muted">{valueHelp[name]}</span>
                </li>
              ))}
              {draft.controls.map((control) => (
                <li key={control.name} className="contents">
                  <code className="font-mono">{`\${${control.name}}`}</code>
                  <span className="text-muted">{control.label || 'A control of the dialog'}</span>
                </li>
              ))}
            </ul>
          </details>
          <div className="flex flex-col gap-1">
            <span className="text-muted">Dialog before the run</span>
            {draft.controls.map((control, index) => (
              <div key={index} className="flex items-center gap-2 in-data-phone:flex-wrap in-data-phone:border-b in-data-phone:border-line in-data-phone:pb-2">
                <input aria-label="Control name" placeholder="name" className="field h-7 w-28 font-mono in-data-phone:min-w-0 in-data-phone:flex-1" value={control.name} onChange={(event) => patchControl(index, { name: event.target.value })} />
                <api.Select label="Control kind" value={control.kind} options={controlKinds} onChange={(kind) => patchControl(index, { kind })} />
                <input aria-label="Control label" placeholder="Label" className="field h-7 min-w-0 flex-1 in-data-phone:basis-full" value={control.label} onChange={(event) => patchControl(index, { label: event.target.value })} />
                <input aria-label="Control value" placeholder={control.kind === 'check' ? 'Value when checked' : 'Start value'} className="field h-7 w-44 font-mono in-data-phone:min-w-0 in-data-phone:flex-1" value={control.value} onChange={(event) => patchControl(index, { value: event.target.value })} />
                <button type="button" className="btn btn-secondary h-7" onClick={() => patch({ controls: draft.controls.filter((_, at) => at !== index) })}>
                  Remove
                </button>
              </div>
            ))}
            <div>
              <button type="button" className="btn btn-secondary h-7" onClick={() => patch({ controls: [...draft.controls, { name: `value${draft.controls.length + 1}`, kind: 'text', label: '', value: '' }] })}>
                Add a control
              </button>
            </div>
          </div>
          {draft.kind !== 'url' && (
            <div className="flex gap-4">
              <api.Checkbox checked={draft.showOutput} onChange={(showOutput) => patch({ showOutput })}>
                Show the output
              </api.Checkbox>
              <api.Checkbox checked={draft.refresh} onChange={(refresh) => patch({ refresh })}>
                Refresh after the run
              </api.Checkbox>
            </div>
          )}
          {error !== null && (
            <p role="alert" className="text-red">
              {error}
            </p>
          )}
        </div>
      )}
    </api.Dialog>
  );
}
