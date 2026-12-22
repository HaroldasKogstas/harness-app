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
  const options = [
    ...(folder === null ? [{ value: '', label: 'Pick a Project' }] : []),
    ...choices.map((project) => ({ value: project.path, label: project.name, title: project.path, detail: project.path, ...(project.path === current ? { off: 'The Session is in this Project' } : {}) })),
  ];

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
      title="Move to Project"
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
      <p className="text-muted">
        Moves <span className="text-text">{session.name ?? session.sessionId.slice(0, 8)}</span> from {session.project?.name ?? 'its folder'} to another Project{device === undefined ? '' : ` of ${device}`}. The Session keeps its ID, its history, its name, its Marks, and its usage. The next Prompt runs in the new folder. The old files go to the Recycle Bin{device === undefined ? '' : ` of ${device}`}.
      </p>
      <div className="flex items-center gap-2">
        <label htmlFor="move-folder" className="w-[96px] flex-none text-muted">
          Project
        </label>
        <Select id="move-folder" label="Project" value={folder ?? ''} options={options} onChange={(value) => setFolder(value === '' ? null : value)} disabled={busy} className="h-[34px] min-w-0 flex-1 text-[13px]" />
        {onBrowse !== undefined && (
          <button type="button" disabled={busy} onClick={() => void onBrowse(folder).then((picked) => picked !== null && setFolder(picked))} className="btn btn-secondary">
            Browse
          </button>
        )}
      </div>
      {folder !== null && <p className="font-mono text-[11px] text-muted">{folder}</p>}
      {refused === undefined ? (
        <Wait text="Checking the move…" />
      ) : (
        refused !== null && (
          <p role="alert" className="text-red">
            {refused}
          </p>
        )
      )}
      {problem !== null && (
        <p role="alert" className="text-red">
          {problem}
        </p>
      )}
    </Dialog>
  );
}
