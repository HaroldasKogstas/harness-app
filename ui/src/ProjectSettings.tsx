import { useState, type ReactNode } from 'react';
import { lastUsedChoice, noModels, type DefaultKey, type ModelList, type ProjectSettings } from '@harness/protocol/launch';
import { DefaultChoice } from './DefaultChoice.tsx';
import { Dialog } from './Dialog.tsx';
import { Wait } from './Wait.tsx';
import { Switch } from './controls.tsx';

function Row({ label, hint, children }: { label: string; hint?: string; children: ReactNode }) {
  return (
    <div className="flex flex-col gap-1">
      <div className="flex items-center gap-3">
        <span className="w-[150px] flex-none text-muted">{label}</span>
        <div className="flex min-w-0 flex-1 items-center gap-2">{children}</div>
      </div>
      {hint !== undefined && <p className="pl-[162px] text-[12px] text-faint">{hint}</p>}
    </div>
  );
}

const projectChoices = [
  { value: '', name: 'Global default' },
  { value: lastUsedChoice, name: 'Last used in this Project' },
];

const defaultRows: Array<[DefaultKey, 'defaultModel' | 'defaultEffort' | 'defaultPermissionMode', string]> = [
  ['model', 'defaultModel', 'Default model'],
  ['effort', 'defaultEffort', 'Default effort'],
  ['permissionMode', 'defaultPermissionMode', 'Default permission mode'],
];

function Fields({ settings, models, onSave, onClose }: { settings: ProjectSettings; models: ModelList; onSave(settings: ProjectSettings): void; onClose(): void }) {
  const [draft, setDraft] = useState(settings);
  return (
    <form
      className="flex flex-col gap-3"
      onSubmit={(event) => {
        event.preventDefault();
        onSave(draft);
      }}
    >
      <Row label="Start command" hint="One command line. It runs in the Session folder before the Engine starts, through the Default shell of the Terminals.">
        <input
          aria-label="Start command"
          value={draft.startCommand ?? ''}
          placeholder="None"
          spellCheck={false}
          onChange={(event) => setDraft({ ...draft, startCommand: event.target.value })}
          className="field flex-1 font-mono text-[12px]"
        />
      </Row>
      <Row label="On resume">
        <Switch label="Also run it when a Session resumes" checked={draft.startOnResume} onChange={(startOnResume) => setDraft({ ...draft, startOnResume })}>
          <span>Also run it when a Session resumes</span>
        </Switch>
      </Row>
      {defaultRows.map(([which, key, label]) => (
        <Row key={key} label={label}>
          <DefaultChoice label={label} which={which} value={draft[key] ?? ''} specials={projectChoices} models={models} onPick={(value) => setDraft({ ...draft, [key]: value === '' ? null : value })} />
        </Row>
      ))}
      <div className="flex justify-end gap-2 pt-1">
        <button type="button" onClick={onClose} className="btn btn-secondary">
          Cancel
        </button>
        <button type="submit" className="btn btn-primary">
          Save
        </button>
      </div>
    </form>
  );
}

export function ProjectSettingsDialog({ name, path, settings, models = noModels, onSave, onClose }: { name: string; path: string; settings: ProjectSettings | null; models?: ModelList; onSave(settings: ProjectSettings): void; onClose(): void }) {
  return (
    <Dialog title={`Project settings: ${name}`} label="Project settings" onClose={onClose}>
      <div className="-mt-2.5 flex flex-col gap-0.5">
        <p className="truncate font-mono text-[11.5px] text-faint" title={path}>
          {path}
        </p>
        <p className="text-[12px] text-faint">All worktrees of the repo share these settings.</p>
      </div>
      {settings === null ? <Wait text="Reading the settings…" /> : <Fields settings={settings} models={models} onSave={onSave} onClose={onClose} />}
    </Dialog>
  );
}
