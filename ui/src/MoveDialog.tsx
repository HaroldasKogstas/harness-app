import { useEffect, useState } from 'react';
import type { ListedSession } from '@harness/protocol/sessions';
import { Select } from './controls.tsx';
import { Dialog } from './Dialog.tsx';
import type { ProjectChoice } from './LaunchOptions.tsx';
import { BusyButton, Wait } from './Wait.tsx';

export function MoveDialog({ session, projects, device, target = null, check, onBrowse, onMove, onClose }: { session: ListedSession; projects: readonly ProjectChoice[]; device?: string; target?: string | null; check(folder: string | null): Promise<string | null>; onBrowse?(start?: string | null): Promise<string | null>; onMove(folder: string): Promise<string | null>; onClose(): void }) {
  const current = session.project?.path ?? null;
  const [folder, setFolder] = useState<string | null>(target);
  const [refused, setRefused] = useState<string | null | undefined>(undefined);
  const [problem, setProblem] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let live = true;
    setRefused(undefined);
    void check(folder).then((reason) => live && setRefused(reason));
    return () => {
      live = false;
    };
  }, [folder, check]);

  const choices = folder === null || projects.some((project) => project.path === folder) ? projects : [{ path: folder, name: folder }, ...projects];
  const options = choices.map((project) => ({ value: project.path, label: project.name, title: project.path, detail: project.path, ...(project.path === current ? { off: 'The Session is in this Project' } : {}) }));

  const move = async (): Promise<void> => {
    if (folder === null) return;
    setBusy(true);
    setProblem(null);
    const error = await onMove(folder);
    setBusy(false);
    if (error === null) onClose();
    else setProblem(error);
  };

  return (
    <Dialog
      title={`Move “${session.name ?? session.sessionId.slice(0, 8)}”${device === undefined ? '' : ` on ${device}`}`}
      label="Move to Project"
      onClose={onClose}
      footer={
        <>
          <button type="button" onClick={onClose} className="btn btn-secondary">
            Cancel
          </button>
          <BusyButton busy={busy} busyText="Moving…" disabled={folder === null || refused !== null} onClick={() => void move()} className="btn btn-primary">
            Move
          </BusyButton>
        </>
      }
    >
      <div className="flex items-center gap-2 in-data-phone:flex-col in-data-phone:items-stretch">
        <label htmlFor="move-folder" className="flex-none text-muted">
          To Project
        </label>
        <Select id="move-folder" label="Project" value={folder ?? ''} shown={folder === null ? 'Pick a Project' : undefined} options={options} findHint="Find a Project" onChange={(value) => setFolder(value)} disabled={busy} className="h-[34px] min-w-0 flex-1 text-base in-data-phone:flex-none" />
        {onBrowse !== undefined && (
          <button type="button" disabled={busy} onClick={() => void onBrowse(folder).then((picked) => picked !== null && setFolder(picked))} className="btn btn-secondary">
            Browse…
          </button>
        )}
      </div>
      {refused === undefined ? (
        <Wait text="Checking the move…" />
      ) : refused !== null ? (
        <p role="alert" className="text-red">
          {refused}
        </p>
      ) : (
        <p className="text-muted">The name, the history, and the marks stay. The next Prompt runs in the new folder.</p>
      )}
      {problem !== null && (
        <p role="alert" className="text-red">
          {problem}
        </p>
      )}
    </Dialog>
  );
}
