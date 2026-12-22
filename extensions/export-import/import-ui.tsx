import { useEffect, useState } from 'react';
import type { ImportPlan, UiApi } from '@harness/extension-api';
import type { shared } from './shared.ts';

const originNames = { app: 'Claude app', cli: 'CLI', rider: 'Rider', harness: 'Harness' } as const;

export function ImportPage({ api, file }: { api: UiApi<typeof shared>; file: string | null }) {
  const [plan, setPlan] = useState<ImportPlan | null>(null);
  const [folder, setFolder] = useState('');
  const [copy, setCopy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const [running, setRunning] = useState(false);

  useEffect(() => {
    if (file === null) return;
    let current = true;
    setPlan(null);
    setProblem(null);
    api.call('inspect', { file }).then(
      (found) => {
        if (!current) return;
        setPlan(found);
        setFolder(found.folder ?? '');
        setCopy(false);
      },
      (error: unknown) => {
        if (current) setProblem(error instanceof Error ? error.message : String(error));
      },
    );
    return () => {
      current = false;
    };
  }, [file]);

  if (file === null) return <p className="p-6 text-faint">Pick a Session bundle or a transcript on the New Session page.</p>;

  const run = (): void => {
    if (plan === null) return;
    setRunning(true);
    setProblem(null);
    api.call('run', { file, folder, copy }).then(
      ({ sessionId }) => {
        setRunning(false);
        api.openSession(sessionId);
      },
      (error: unknown) => {
        setRunning(false);
        setProblem(error instanceof Error ? error.message : String(error));
      },
    );
  };

  return (
    <div className="flex min-h-0 flex-1 flex-col gap-3 p-6">
      <h1 className="text-xl">Import Session</h1>
      <p className="font-mono text-[12px] text-muted">{file}</p>
      {plan === null && problem === null && <api.Wait text="Reading the file…" />}
      {plan !== null && (
        <>
          <p>
            <span className="text-text">{plan.name ?? plan.sessionId.slice(0, 8)}</span>
            <span className="ml-2 text-[12px] text-muted">
              {plan.kind === 'bundle' ? 'Session bundle' : 'Transcript'} · {originNames[plan.origin]}
              {plan.device === null ? '' : ` · ${plan.device}`}
            </span>
          </p>
          <label className="flex flex-col gap-1">
            <span className="type-module-title">Target folder</span>
            {plan.folder === null && <span className="text-[12px] text-muted">{plan.cwd === null ? 'The transcript names no folder.' : `The folder where it ran is not on this PC: ${plan.cwd}`} Pick a folder.</span>}
            <span className="flex gap-1.5">
              <input aria-label="Target folder" className="field h-7 flex-1" value={folder} onChange={(event) => setFolder(event.target.value)} />
              <button type="button" className="btn btn-secondary" onClick={() => void api.pickFolder(folder).then((picked) => picked !== null && setFolder(picked))}>
                Pick folder
              </button>
            </span>
          </label>
          {plan.taken && (
            <div role="radiogroup" aria-label="This Session is on this PC" className="flex flex-col gap-1">
              <span className="text-[12px] text-muted">A Session with this ID is already on this PC.</span>
              <button type="button" className="btn btn-secondary self-start" onClick={() => api.openSession(plan.sessionId)}>
                Open the existing Session
              </button>
              <api.Checkbox checked={copy} onChange={setCopy}>
                Import a copy with a new ID
              </api.Checkbox>
            </div>
          )}
          <api.BusyButton busy={running} busyText="Importing…" className="btn btn-secondary self-start" disabled={folder.trim() === '' || (plan.taken && !copy)} onClick={run}>
            Import
          </api.BusyButton>
        </>
      )}
      {problem !== null && (
        <p role="alert" className="text-red">
          {problem}
        </p>
      )}
    </div>
  );
}
