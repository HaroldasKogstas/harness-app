import { useState, type ReactNode } from 'react';
import { lastUsedChoice, noModels, type DefaultKey, type ModelList, type ProjectSettings } from '@harness/protocol/launch';
import { DefaultChoice } from './DefaultChoice.tsx';
import { Dialog } from './Dialog.tsx';
import { Wait } from './Wait.tsx';
import { Switch } from './controls.tsx';

function Row({ label = '', hint, children }: { label?: string; hint?: string; children: ReactNode }) {
  return (
    <div className="flex flex-col gap-1">
      <div className="flex items-center gap-3 in-data-phone:flex-col in-data-phone:items-stretch in-data-phone:gap-1.5">
        <span className="w-[150px] flex-none text-muted in-data-phone:w-auto in-data-phone:empty:hidden">{label}</span>
        <div className="flex min-w-0 flex-1 items-center gap-2 in-data-phone:flex-wrap in-data-phone:[&>.select-box]:w-full">{children}</div>
      </div>
      {hint !== undefined && <p className="pl-[162px] text-sm text-muted in-data-phone:pl-0">{hint}</p>}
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

const formId = 'project-settings';

function Fields({ settings, models, onSave }: { settings: ProjectSettings; models: ModelList; onSave(settings: ProjectSettings): void }) {
  const [draft, setDraft] = useState(settings);
  return (
    <form
      id={formId}
      className="flex flex-col gap-3"
      onSubmit={(event) => {
        event.preventDefault();
        onSave(draft);
      }}
    >
      <Row label="Start command" hint="Runs in the folder of a new Session, before Claude starts.">
        <input
          aria-label="Start command"
          value={draft.startCommand ?? ''}
          placeholder="None"
          spellCheck={false}
          onChange={(event) => setDraft({ ...draft, startCommand: event.target.value })}
          className="field flex-1 font-mono text-sm"
        />
      </Row>
      <Row>
        <Switch label="Also run it when a Session resumes" checked={draft.startOnResume} onChange={(startOnResume) => setDraft({ ...draft, startOnResume })}>
          <span>Also run it when a Session resumes</span>
        </Switch>
      </Row>
      <div className="h-px bg-line" />
      {defaultRows.map(([which, key, label]) => (
        <Row key={key} label={label}>
          <DefaultChoice label={label} which={which} value={draft[key] ?? ''} specials={projectChoices} models={models} className="w-64" onPick={(value) => setDraft({ ...draft, [key]: value === '' ? null : value })} />
        </Row>
      ))}
    </form>
  );
}

export function ProjectSettingsDialog({ name, path, settings, models = noModels, onSave, onClose }: { name: string; path: string; settings: ProjectSettings | null; models?: ModelList; onSave(settings: ProjectSettings): void; onClose(): void }) {
  return (
    <Dialog
      title={`Project settings: ${name}`}
      label="Project settings"
      onClose={onClose}
      footer={
        <>
          <button type="button" onClick={onClose} className="btn btn-secondary">
            Cancel
          </button>
          <button type="submit" form={formId} disabled={settings === null} className="btn btn-primary">
            Save
          </button>
        </>
      }
    >
      <p className="-mt-2.5 truncate text-sm text-muted" title={path}>
        {path}
      </p>
      {settings === null ? <Wait text="Reading the settings…" /> : <Fields settings={settings} models={models} onSave={onSave} />}
    </Dialog>
  );
}
