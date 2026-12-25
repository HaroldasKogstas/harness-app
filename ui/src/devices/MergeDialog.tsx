import { useState } from 'react';
import { Select } from '../controls.tsx';
import { Dialog } from '../Dialog.tsx';
import type { ProjectChoice } from '../LaunchOptions.tsx';
import type { PeerPlace } from './sidebar.ts';

export function MergeDialog({ places, projects, onMerge, onClose }: { places: readonly PeerPlace[]; projects: readonly ProjectChoice[]; onMerge(path: string): void; onClose(): void }) {
  const [folder, setFolder] = useState<string | null>(null);
  const options = projects.map((project) => ({ value: project.path, label: project.name, title: project.path, detail: project.path }));
  const names = [...new Set(places.map((place) => place.device.name))].join(' and ');
  return (
    <Dialog
      title={`Show “${places[0]?.name}” of ${names} together with a Project of this PC`}
      label="Merge with a Project"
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
      <div className="flex items-center gap-2">
        <label htmlFor="merge-folder" className="flex-none text-muted">
          Project
        </label>
        <Select id="merge-folder" label="Project" value={folder ?? ''} shown={folder === null ? 'Pick a Project' : undefined} options={options} findHint="Find a Project" onChange={(value) => setFolder(value)} className="h-[34px] min-w-0 flex-1 text-base" />
      </div>
      <p className="text-muted">Only this list changes: no file moves. “Split by Device” in the menu of the Project undoes it.</p>
    </Dialog>
  );
}
