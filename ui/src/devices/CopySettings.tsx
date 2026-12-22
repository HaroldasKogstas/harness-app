import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { ServerMessage } from '@harness/protocol';
import type { SettingGroup, SettingsCopyClientMessage, SettingsCopyServerMessage } from '@harness/protocol/settings-copy';
import { stamp } from '@harness/protocol/when';
import { Dialog } from '../Dialog.tsx';
import { Switch } from '../controls.tsx';
import { Icon } from '../icons.tsx';
import { BusyButton, Wait } from '../Wait.tsx';

const answerMs = 30_000;

type ReadAnswer = Extract<SettingsCopyServerMessage, { type: 'device-settings' }>;

type DoneAnswer = Extract<SettingsCopyServerMessage, { type: 'device-settings-done' }>;

export type SettingsCopy = { receive(message: ServerMessage): void; read(deviceId: string): Promise<ReadAnswer>; apply(deviceId: string, groups: SettingGroup[]): Promise<DoneAnswer>; undo(): Promise<DoneAnswer> };

export function useSettingsCopy(post: (message: SettingsCopyClientMessage) => void): SettingsCopy {
  const waits = useRef(new Map<number, (message: SettingsCopyServerMessage) => void>());
  const count = useRef(0);
  const sender = useRef(post);
  sender.current = post;
  const receive = useCallback((message: ServerMessage) => {
    if (message.type !== 'device-settings' && message.type !== 'device-settings-done') return;
    waits.current.get(message.id)?.(message);
    waits.current.delete(message.id);
  }, []);
  const ask = useCallback(
    (make: (id: number) => SettingsCopyClientMessage): Promise<SettingsCopyServerMessage> =>
      new Promise((resolve, reject) => {
        const id = ++count.current;
        const timer = setTimeout(() => {
          waits.current.delete(id);
          reject(new Error('The engine server gave no answer. Try again.'));
        }, answerMs);
        waits.current.set(id, (message) => {
          clearTimeout(timer);
          resolve(message);
        });
        sender.current(make(id));
      }),
    [],
  );
  return useMemo(
    () => ({
      receive,
      read: (deviceId) => ask((id) => ({ type: 'device-settings-read', id, deviceId })) as Promise<ReadAnswer>,
      apply: (deviceId, groups) => ask((id) => ({ type: 'device-settings-apply', id, deviceId, groups })) as Promise<DoneAnswer>,
      undo: () => ask((id) => ({ type: 'device-settings-undo', id })) as Promise<DoneAnswer>,
    }),
    [receive, ask],
  );
}

const viewGroups: readonly SettingGroup[] = ['look', 'zoom', 'sidebar', 'chat', 'rail'];

const settingsCount = (count: number): string => `${count} ${count === 1 ? 'setting' : 'settings'}`;

const messageOf = (error: unknown): string => (error instanceof Error ? error.message : String(error));

export function CopySettingsDialog({ device, copy, onClose }: { device: { deviceId: string; name: string }; copy: SettingsCopy; onClose(): void }) {
  const [read, setRead] = useState<ReadAnswer | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [undo, setUndo] = useState<number | null>(null);
  const [done, setDone] = useState<string | null>(null);
  const [off, setOff] = useState<ReadonlySet<SettingGroup>>(() => new Set(viewGroups));
  const [folds, setFolds] = useState<ReadonlySet<SettingGroup>>(new Set());
  const load = useCallback(() => {
    copy.read(device.deviceId).then(
      (answer) => {
        setRead(answer);
        setUndo(answer.undo);
        setError(answer.error);
      },
      (fault: unknown) => setError(messageOf(fault)),
    );
  }, [copy, device.deviceId]);
  useEffect(load, [load]);
  const preview = read?.preview ?? null;
  const groups = preview?.groups ?? [];
  const picked = groups.filter((group) => group.changes.length > 0 && !off.has(group.group));
  const count = picked.reduce((sum, group) => sum + group.changes.length, 0);
  const differing = groups.reduce((sum, group) => sum + group.changes.length, 0);
  const toggle = (set: ReadonlySet<SettingGroup>, group: SettingGroup): ReadonlySet<SettingGroup> => {
    const next = new Set(set);
    if (next.has(group)) next.delete(group);
    else next.add(group);
    return next;
  };
  const apply = async (): Promise<void> => {
    const answer = await copy.apply(
      device.deviceId,
      picked.map((group) => group.group),
    );
    setUndo(answer.undo);
    if (answer.error !== null) throw new Error(answer.error);
    setDone(`${settingsCount(answer.changed)} of ${device.name} ${answer.changed === 1 ? 'is' : 'are'} now in effect on this PC.${answer.restart ? ' The Extension switches apply after a restart of the Harness (Settings > Extensions).' : ''}`);
    load();
  };
  const undoLast = async (): Promise<void> => {
    const answer = await copy.undo();
    setUndo(answer.undo);
    if (answer.error !== null) throw new Error(answer.error);
    setDone(`Undo put back ${settingsCount(answer.changed)}.${answer.restart ? ' The Extension switches apply after a restart of the Harness.' : ''}`);
    load();
  };
  return (
    <Dialog
      title={`Copy settings from ${device.name}`}
      wide
      onClose={onClose}
      footer={
        <>
          {undo !== null && (
            <BusyButton className="btn btn-plain border-line px-3" busyText="Undoing…" title={`Put back the settings of this PC from ${stamp(undo)}`} onClick={undoLast}>
              Undo the last copy
            </BusyButton>
          )}
          <span className="flex-1" />
          <button type="button" className="btn btn-secondary" onClick={onClose}>
            Close
          </button>
          <BusyButton className="btn btn-primary" disabled={count === 0} busyText="Copying…" onClick={apply}>
            {count === 0 ? 'Copy' : `Copy ${settingsCount(count)}`}
          </BusyButton>
        </>
      }
    >
      <p className="text-muted">The settings of the groups that you pick become the settings of this PC. The settings of one PC never travel: paths, programs, the shell, ports, the permission mode, the Keep going Prompt, the update checks, and the Device link.</p>
      {done !== null && (
        <p role="status" className="text-text">
          {done}
        </p>
      )}
      {error !== null && (
        <p role="alert" className="text-red">
          {error}
        </p>
      )}
      {read === null && error === null && <Wait text={`Reading the settings of ${device.name}…`} />}
      {preview !== null && (
        <div data-testid="copy-settings-groups" className="flex flex-col gap-0.5">
          {groups.map((group) => {
            const same = group.changes.length === 0;
            const folded = !folds.has(group.group);
            return (
              <div key={group.group} role="group" aria-label={group.name} className={`border-l-2 py-1 pl-3 ${same ? 'border-transparent opacity-50' : off.has(group.group) ? 'border-line' : 'border-acc'}`}>
                <div className="flex min-w-0 items-center gap-2.5">
                  <Switch label={`Copy ${group.name}`} checked={!same && !off.has(group.group)} disabled={same} onChange={() => setOff((current) => toggle(current, group.group))} />
                  <span className="min-w-0 flex-1 truncate text-text">{group.name}</span>
                  <span className="font-mono text-[11px] text-faint">{same ? 'the same' : `${group.changes.length} ${group.changes.length === 1 ? 'change' : 'changes'}`}</span>
                  <button type="button" aria-expanded={!folded} aria-label={`Show the changes of ${group.name}`} disabled={same} className="btn btn-plain h-6 px-1.5" onClick={() => setFolds((current) => toggle(current, group.group))}>
                    <Icon name="down" className={`size-3 ${folded ? '' : 'rotate-180'}`} />
                  </button>
                </div>
                {!folded && !same && (
                  <ul className="flex flex-col gap-0.5 py-1 pl-11 text-[12px]">
                    {group.changes.map((change) => (
                      <li key={change.id} className="flex min-w-0 flex-wrap items-baseline gap-x-2">
                        <span className="min-w-48 text-muted">{change.name}</span>
                        <span className="min-w-0 truncate font-mono text-faint" title={change.here}>
                          {change.here}
                        </span>
                        <span className="text-faint">→</span>
                        <span className="min-w-0 truncate font-mono text-text" title={change.there}>
                          {change.there}
                        </span>
                        {change.lines?.map((line) => (
                          <span key={line} className="min-w-0 basis-full truncate pl-3 text-faint" title={line}>
                            {line}
                          </span>
                        ))}
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            );
          })}
          <p className="pt-2 text-[12px] text-faint">
            {settingsCount(differing)} {differing === 1 ? 'differs' : 'differ'} from {device.name}
            {preview.version === '' ? '' : ` (version ${preview.version})`}.{preview.dropped > 0 ? ` ${settingsCount(preview.dropped)} of ${device.name} ${preview.dropped === 1 ? 'does' : 'do'} not fit this version and ${preview.dropped === 1 ? 'stays' : 'stay'} out.` : ''}
          </p>
        </div>
      )}
    </Dialog>
  );
}

export function CopySettingsButton({ device, copy, short = false, className = 'btn btn-plain h-[30px] min-w-0 border-line px-3' }: { device: { deviceId: string; name: string; online: boolean }; copy: SettingsCopy; short?: boolean; className?: string }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button type="button" aria-label={`Copy settings from ${device.name}…`} disabled={!device.online} title={device.online ? `Copy the settings of ${device.name} to this PC, with a preview and an undo` : `${device.name} is offline`} className={className} onClick={() => setOpen(true)}>
        <span className="min-w-0 truncate">{short ? 'Copy settings…' : `Copy settings from ${device.name}…`}</span>
      </button>
      {open && <CopySettingsDialog device={device} copy={copy} onClose={() => setOpen(false)} />}
    </>
  );
}
