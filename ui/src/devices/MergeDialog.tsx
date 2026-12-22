import { useState } from 'react';
import { Select } from '../controls.tsx';
import { Dialog } from '../Dialog.tsx';
import type { ProjectChoice } from '../LaunchOptions.tsx';
import type { PeerPlace } from './sidebar.ts';

export function MergeDialog({ places, projects, onMerge, onClose }: { places: readonly PeerPlace[]; projects: readonly ProjectChoice[]; onMerge(path: string): void; onClose(): void }) {
  const [folder, setFolder] = useState<string | null>(null);
  const options = [...(folder === null ? [{ value: '', label: 'Pick a Project' }] : []), ...projects.map((project) => ({ value: project.path, label: project.name, title: project.path, detail: project.path }))];
  const names = [...new Set(places.map((place) => place.device.name))].join(' and ');
  return (
    <Dialog
      title="Merge with a Project"
      onClose={onClose}
      footer={
        <>
          <button type="button" onClick={onClose} className="btn btn-secondary">
            Cancel
          </button>
          <button
            type="button"
            disabled={folder === null}
            onClick={() => {
              if (folder === null) return;
              onMerge(folder);
              onClose();
            }}
            className="btn btn-primary"
          >
            Merge
          </button>
        </>
      }
    >
      <p className="text-muted">
        Shows <span className="text-text">{places[0]?.name}</span> of {names} together with a Project of this PC. Only the list of this PC changes: no file moves. Split by Device in the menu of the Project undoes it.
      </p>
      <div className="flex items-center gap-2">
        <label htmlFor="merge-folder" className="w-[96px] flex-none text-muted">
          Project
        </label>
        <Select id="merge-folder" label="Project" value={folder ?? ''} options={options} onChange={(value) => setFolder(value === '' ? null : value)} className="h-[34px] min-w-0 flex-1 text-[13px]" />
      </div>
      {folder !== null && <p className="font-mono text-[11px] text-muted">{folder}</p>}
    </Dialog>
  );
}
