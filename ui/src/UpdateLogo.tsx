import { createContext, use, useEffect, useRef, useState, type ReactNode } from 'react';
import type { BuildsView } from '@harness/protocol/builds';
import { Dialog } from './Dialog.tsx';
import { Icon } from './icons.tsx';
import { commitsText, newerText, runningVersion, sourceText, stepNames, updateNowText, WhatsNew } from './SettingsPage.tsx';
import { WhatsNewDialog } from './WhatsNewDialog.tsx';

const shortestSearchMs = 1000;
const noteMs = 4000;

type LogoUpdate = { searching: boolean; upToDate: boolean; ready: boolean; running: boolean; title: string; failed: boolean; ask(): void; openUpdates(): void; dismiss(): void };

export const LogoUpdateContext = createContext<LogoUpdate | null>(null);

export const useLogoUpdate = (): LogoUpdate | null => use(LogoUpdateContext);

const changesText = (count: number): string => `${count} ${count === 1 ? 'change' : 'changes'}`;

function useSearching(view: BuildsView): { searching: boolean; upToDate: boolean } {
  const update = view.update;
  const [searching, setSearching] = useState(false);
  const [upToDate, setUpToDate] = useState(false);
  const seen = useRef<{ checkedAt: string | null; checking: boolean } | null>(null);
  const since = useRef(0);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const checking = update?.checking === true;
  const checkedAt = update === undefined ? undefined : update.checkedAt;
  const clean = update !== undefined && !update.available && update.error == null;
  useEffect(() => () => clearTimeout(timer.current), []);
  useEffect(() => {
    if (checkedAt === undefined) return;
    const before = seen.current;
    seen.current = { checkedAt, checking };
    const start = (): void => {
      clearTimeout(timer.current);
      since.current = Date.now();
      setSearching(true);
      setUpToDate(false);
    };
    if (checking) {
      if (before?.checking !== true) start();
      return;
    }
    if (before === null) return;
    const found = checkedAt !== before.checkedAt;
    if (!found && !before.checking) return;
    if (!before.checking) start();
    timer.current = setTimeout(() => {
      setSearching(false);
      if (found && clean && document.hasFocus()) setUpToDate(true);
    }, Math.max(0, since.current + shortestSearchMs - Date.now()));
  }, [checking, checkedAt, clean]);
  useEffect(() => {
    if (!upToDate) return;
    const timer = setTimeout(() => setUpToDate(false), noteMs);
    return () => clearTimeout(timer);
  }, [upToDate]);
  return { searching, upToDate };
}

function useFailed(view: BuildsView): [boolean, () => void] {
  const running = view.update?.running === true;
  const failed = view.update?.last?.ok === false;
  const [shown, setShown] = useState(false);
  const before = useRef(running);
  useEffect(() => {
    if (before.current && !running && failed) setShown(true);
    if (running) setShown(false);
    before.current = running;
  }, [running, failed]);
  return [shown, () => setShown(false)];
}

export function LogoUpdateProvider({ view, onUpdate, onOpenUpdates, onWhatsNewSeen, children }: { view: BuildsView; onUpdate(): void; onOpenUpdates(): void; onWhatsNewSeen(): void; children: ReactNode }) {
  const update = view.update;
  const [seen, setSeen] = useState<string | null>(null);
  const whatsNew = view.whatsNew != null && view.whatsNew.version !== seen ? view.whatsNew : null;
  const { searching, upToDate } = useSearching(view);
  const [failed, dismiss] = useFailed(view);
  const [asking, setAsking] = useState(false);
  const running = update?.running === true;
  const ready = update?.available === true && !running;
  const newer = update?.newer ?? null;
  const channel = update?.channel ?? null;
  const from = channel === null ? '' : ` from ${sourceText(channel)}`;
  const title = running
    ? `Updating: ${update?.step != null ? stepNames[update.step] : 'download'}…`
    : newer !== null
      ? `Update ready${from}: ${newerText(newer, update?.version)}, with ${changesText(newer.count)}. Click to update.`
      : `Update ready${from}. Click to update.`;
  const value: LogoUpdate = { searching, upToDate, ready, running, title, failed, ask: () => setAsking(true), openUpdates: onOpenUpdates, dismiss };
  return (
    <LogoUpdateContext value={value}>
      {children}
      {whatsNew !== null && (
        <WhatsNewDialog
          whatsNew={whatsNew}
          notes={update?.channel?.notes}
          onClose={() => {
            setSeen(whatsNew.version);
            onWhatsNewSeen();
          }}
        />
      )}
      {asking && ready && (
        <Dialog
          title="Update the Harness"
          onClose={() => setAsking(false)}
          footer={
            <>
              <button type="button" className="btn btn-secondary" autoFocus onClick={() => setAsking(false)}>
                Not now
              </button>
              <button
                type="button"
                className="btn btn-primary"
                disabled={view.running !== null || update?.checking === true}
                onClick={() => {
                  setAsking(false);
                  onUpdate();
                }}
              >
                Update now
              </button>
            </>
          }
        >
          <p>Version that runs: {runningVersion(view)}.</p>
          <p>
            New version: {newer === null ? 'ready' : `${newerText(newer, update?.version)}, with ${changesText(newer.count)}`}. <WhatsNew update={update} />
          </p>
          {channel !== null && <p>Source: {sourceText(channel)}.</p>}
          {channel !== null && commitsText(channel) !== null && <p className="text-muted">{commitsText(channel)}</p>}
          <p className="text-muted">{updateNowText}</p>
        </Dialog>
      )}
    </LogoUpdateContext>
  );
}

export function UpdateLogoButton({ update, children }: { update: LogoUpdate; children: ReactNode }) {
  const look = `logo logo-update no-drag flex-none${update.searching || update.running ? ' logo-search' : ''}`;
  if (update.running)
    return (
      <span data-testid="logo" data-update="running" title={update.title} className={look}>
        <Icon name="update" className="size-4" />
        {children}
      </span>
    );
  return (
    <button type="button" data-testid="logo" data-update="ready" aria-label="Update the Harness" title={update.title} className={look} onClick={update.ask}>
      <Icon name="update" className="size-4" />
      {children}
    </button>
  );
}

export function UpToDateNote() {
  return (
    <span role="status" data-testid="logo-note" className="logo-note">
      Harness is up to date
    </span>
  );
}

export function UpdateFailedBar() {
  const update = useLogoUpdate();
  if (update === null || !update.failed) return null;
  return (
    <p role="alert" data-testid="update-failed" className="flex items-center gap-3 rounded-[3px] border border-red px-4 py-2 text-red">
      <span className="min-w-0 flex-1">The update failed. Settings &gt; Updates shows the output.</span>
      <button
        type="button"
        className="btn btn-secondary"
        onClick={() => {
          update.dismiss();
          update.openUpdates();
        }}
      >
        Open Updates
      </button>
      <button type="button" className="btn btn-plain" onClick={update.dismiss}>
        Close
      </button>
    </p>
  );
}
