import { useRef, useState, type ReactNode } from 'react';
import type { GitOperationView } from '@harness/extension-api';
import type { GitUi } from '../Page.tsx';
import { CommandLine, OperationFailure, OperationProgress, RepoChangedNote, SessionNote } from './parts.tsx';
import { useEnterConfirm } from './enter.ts';
import { waitTexts } from './texts.ts';

export type GitDialogProps = {
  api: GitUi;
  repo: string;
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
  children?: ReactNode;
};

export function GitDialog({ api, repo, title, command, confirm, busyText, off = null, sessions = false, wide, onRun, onDone, onClose, onCancel = onClose, children }: GitDialogProps) {
  const [since, setSince] = useState<number | null>(null);
  const [failed, setFailed] = useState<GitOperationView | null>(null);
  const [ran, setRan] = useState(false);
  const marker = useRef<HTMLSpanElement>(null);
  useEnterConfirm(marker, since === null);
  const run = async (): Promise<void> => {
    setFailed(null);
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
    } finally {
      setSince(null);
    }
  };
  return (
    <api.Dialog
      title={title}
      onClose={onCancel}
      {...(wide === undefined ? {} : { wide })}
      footer={
        <>
          <button type="button" onClick={onCancel} className="btn btn-secondary">
            {failed === null && since === null ? 'Cancel' : 'Close'}
          </button>
          <api.BusyButton data-git-confirm="" className="btn btn-primary" disabled={off !== null} title={off ?? confirm} busyText={busyText ?? waitTexts.running(confirm)} onClick={run}>
            {confirm}
          </api.BusyButton>
        </>
      }
    >
      <span ref={marker} hidden />
      {children}
      <CommandLine command={command} />
      {!ran && <RepoChangedNote api={api} repo={repo} />}
      {sessions && <SessionNote api={api} repo={repo} />}
      {since !== null && <OperationProgress api={api} repo={repo} since={since} />}
      {failed !== null && <OperationFailure view={failed} />}
    </api.Dialog>
  );
}
