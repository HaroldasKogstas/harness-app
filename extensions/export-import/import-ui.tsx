import { useEffect, useState, type DragEvent, type ReactNode } from 'react';
import type { ImportPlan, OpenFileOptions, UiApi } from '@harness/extension-api';
import type { shared } from './shared.ts';

const originNames = { app: 'Claude app', cli: 'CLI', rider: 'Rider', harness: 'Harness' } as const;

export const importFiles: OpenFileOptions = { filters: [{ name: 'Session bundle or transcript', extensions: ['zip', 'jsonl'] }] };

const messageOf = (error: unknown): string => (error instanceof Error ? error.message : String(error));

function Row({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="import-row">
      <span className="text-muted">{label}</span>
      <div className="flex min-w-0 flex-col items-start gap-1.5">{children}</div>
    </div>
  );
}

export function ImportPage({ api, file, onFile }: { api: UiApi<typeof shared>; file: string | null; onFile(file: string): void }) {
  const phone = api.usePhone();
  const [plan, setPlan] = useState<ImportPlan | null>(null);
  const [folder, setFolder] = useState('');
  const [copy, setCopy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const [running, setRunning] = useState(false);
  const [over, setOver] = useState(false);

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
        if (current) setProblem(messageOf(error));
      },
    );
    return () => {
      current = false;
    };
  }, [file]);

  const pick = (): void => void api.openDialog(importFiles).then((picked) => picked !== null && onFile(picked));
  const ready = plan !== null && folder.trim() !== '' && (!plan.taken || copy);
  const run = (): void => {
    if (!ready || running) return;
    setRunning(true);
    setProblem(null);
    api.call('run', { file: file ?? '', folder, copy }).then(
      ({ sessionId }) => {
        setRunning(false);
        api.openSession(sessionId);
      },
      (error: unknown) => {
        setRunning(false);
        setProblem(messageOf(error));
      },
    );
  };
  const drop = (event: DragEvent): void => {
    setOver(false);
    const dropped = event.dataTransfer.files[0];
    if (dropped === undefined) return;
    event.preventDefault();
    const path = api.pathOf(dropped);
    if (path === null || !/\.(zip|jsonl)$/i.test(path)) setProblem('This is no Session bundle (.zip) and no transcript (.jsonl).');
    else onFile(path);
  };

  return (
    <div
      className={`import-page ${over ? 'outline-2 -outline-offset-4 outline-acc' : ''}`}
      onDragOver={(event) => {
        if (!event.dataTransfer.types.includes('Files')) return;
        event.preventDefault();
        setOver(true);
      }}
      onDragLeave={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setOver(false);
      }}
      onDrop={drop}
    >
      {phone ? <api.PhoneTitle title="Import Session" /> : <h1 className="text-xl">Import Session</h1>}
      <p className="text-muted">A Session bundle (.zip) or a transcript (.jsonl) becomes a Session of this PC. The file itself stays as it is.</p>
      {file === null && (
        <div className="flex flex-wrap items-center gap-3">
          <button type="button" className="btn btn-primary h-7 px-3" onClick={pick}>
            Choose a file…
          </button>
          <span className="text-muted">Or drop it on this page.</span>
        </div>
      )}
      {file !== null && (
        <form
          className="flex flex-col"
          onSubmit={(event) => {
            event.preventDefault();
            run();
          }}
        >
          <Row label="File">
            <span className="font-mono text-sm break-all text-text select-text">{file}</span>
            <button type="button" className="btn btn-secondary h-7 px-3" disabled={running} onClick={pick}>
              Choose another file…
            </button>
          </Row>
          {plan === null && problem === null && <api.Wait text="Reading the file…" />}
          {plan !== null && (
            <>
              <Row label="Session">
                <span className="text-text">{plan.name ?? 'A Session with no name'}</span>
                <span className="text-sm text-muted">
                  {plan.kind === 'bundle' ? 'Session bundle' : 'Transcript'} · {originNames[plan.origin]}
                  {plan.device === null ? '' : ` · from ${plan.device}`}
                </span>
              </Row>
              <Row label="Target folder">
                <span className="flex w-full gap-1.5">
                  <input aria-label="Target folder" className="field h-7 min-w-0 flex-1" spellCheck={false} value={folder} onChange={(event) => setFolder(event.target.value)} />
                  <button type="button" className="btn btn-secondary h-7 px-3" onClick={() => void api.pickFolder(folder).then((picked) => picked !== null && setFolder(picked))}>
                    Pick folder
                  </button>
                </span>
                <span className="text-sm text-muted">{plan.folder !== null ? 'The Session goes on in this folder.' : `${plan.cwd === null ? 'The transcript names no folder.' : `The folder where it ran is not on this PC: ${plan.cwd}.`} ${folder.trim() === '' ? 'Pick a folder.' : 'The Session goes on in this one.'}`}</span>
              </Row>
              {plan.taken && (
                <Row label="Already here">
                  <span className="text-text">This Session is already on this PC.</span>
                  <button type="button" className="btn btn-secondary h-7 px-3" onClick={() => api.openSession(plan.sessionId)}>
                    Open the existing Session
                  </button>
                  <api.Checkbox checked={copy} onChange={setCopy}>
                    Import a copy with a new ID
                  </api.Checkbox>
                </Row>
              )}
              <div className="pt-4">
                <api.BusyButton type="submit" busy={running} busyText="Importing…" className="btn btn-primary h-7 px-4" disabled={!ready}>
                  Import
                </api.BusyButton>
              </div>
            </>
          )}
        </form>
      )}
      {problem !== null && (
        <p role="alert" className="text-red">
          {problem}
        </p>
      )}
    </div>
  );
}
