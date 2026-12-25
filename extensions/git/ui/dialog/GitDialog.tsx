import { createContext, useEffect, useRef, useState, type ReactNode } from 'react';
import type { GitOperationView } from '@harness/extension-api';
import type { GitUi } from '../Page.tsx';
import { errorText } from '../FileList.tsx';
import { CommandLine, OperationFailure, RepoChangedNote, SessionNote, useRunning } from './parts.tsx';
import { useEnterConfirm } from './enter.ts';
import { lineText, waitTexts } from './texts.ts';

const longMs = 2000;

export const Running = createContext(false);

export type GitDialogProps = {
  api: GitUi;
  repo: string | null;
  folder?: string;
  title: string;
  command: string;
  confirm: string;
  busyText?: string;
  off?: string | null;
  sessions?: boolean;
  wide?: boolean;
  onRun(): Promise<{ operation: GitOperationView } | null | void | false>;
  onDone?(operation: GitOperationView | null): void;
  onClose(): void;
  onCancel?(): void;
  help?(failed: GitOperationView, again: () => void): ReactNode;
  children?: ReactNode;
};

export function GitDialog({ api, repo, folder, title, command, confirm, busyText, off = null, sessions = false, wide, onRun, onDone, onClose, onCancel = onClose, help, children }: GitDialogProps) {
  const [since, setSince] = useState<number | null>(null);
  const [failed, setFailed] = useState<GitOperationView | null>(null);
  const [broken, setBroken] = useState<string | null>(null);
  const [ran, setRan] = useState(false);
  const [long, setLong] = useState(false);
  const [again, setAgain] = useState(false);
  const marker = useRef<HTMLSpanElement>(null);
  const view = useRunning(api, repo, since, folder);
  useEnterConfirm(marker, since === null);
  useEffect(() => void [...(marker.current?.parentElement?.querySelectorAll('[role="alert"]') ?? [])].at(-1)?.scrollIntoView?.({ block: 'nearest' }), [broken, failed]);
  useEffect(() => {
    setLong(false);
    if (since === null) return;
    const timer = setTimeout(() => setLong(true), longMs);
    return () => clearTimeout(timer);
  }, [since]);
  const run = async (): Promise<void> => {
    setFailed(null);
    setBroken(null);
    setRan(true);
    setSince(Date.now());
    try {
      const answer = await onRun();
      if (answer === false) return;
      const operation = answer?.operation ?? null;
      if (operation !== null && operation.state !== 'done') {
        setFailed(operation);
        return;
      }
      onDone?.(operation);
      onClose();
    } catch (error) {
      setBroken(errorText(error));
    } finally {
      setSince(null);
    }
  };
  useEffect(() => {
    if (!again) return;
    setAgain(false);
    void run();
  }, [again]);
  return (
    <api.Dialog
      title={title}
      onClose={onCancel}
      {...(wide === undefined ? {} : { wide })}
      footer={
        <>
          {since !== null && <api.Wait text={view === null ? (busyText ?? waitTexts.running(confirm)) : lineText(view)} className="flex-1" />}
          {long && view !== null && (
            <button type="button" title="The operation goes on, and the toolbar shows it" onClick={onCancel} className="btn btn-secondary">
              Hide
            </button>
          )}
          <button type="button" onClick={() => (view === null ? onCancel() : void api.call('cancelOperation', { id: view.id }))} className="btn btn-secondary">
            {failed === null ? 'Cancel' : 'Close'}
          </button>
          <button type="button" data-git-confirm="" className="btn btn-primary" disabled={off !== null || since !== null} aria-busy={since !== null || undefined} title={off ?? undefined} onClick={() => void run()}>
            {confirm}
          </button>
        </>
      }
    >
      <span ref={marker} hidden />
      <Running value={since !== null}>{children}</Running>
      <CommandLine command={command} />
      {!ran && <RepoChangedNote api={api} repo={repo} />}
      {sessions && repo !== null && <SessionNote api={api} repo={repo} />}
      {broken !== null && (
        <p role="alert" className="text-red">
          {broken}
        </p>
      )}
      {failed !== null && <OperationFailure view={failed}>{help?.(failed, () => setAgain(true))}</OperationFailure>}
    </api.Dialog>
  );
}
