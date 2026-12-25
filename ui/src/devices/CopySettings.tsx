import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { ServerMessage } from '@harness/protocol';
import type { SettingGroup, SettingsCopyClientMessage, SettingsCopyServerMessage } from '@harness/protocol/settings-copy';
import { stamp } from '@harness/protocol/when';
import { Dialog } from '../Dialog.tsx';
import { Checkbox } from '../controls.tsx';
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
          reject(new Error('The Harness did not answer. Try again.'));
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

const countOf = (count: number, one: string): string => `${count} ${one}${count === 1 ? '' : 's'}`;

const settingsCount = (count: number): string => countOf(count, 'setting');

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
  const rows = groups.filter((group) => group.changes.length > 0);
  const same = groups.filter((group) => group.changes.length === 0);
  const picked = rows.filter((group) => !off.has(group.group));
  const count = picked.reduce((sum, group) => sum + group.changes.length, 0);
  const differing = rows.reduce((sum, group) => sum + group.changes.length, 0);
  const version = preview === null || preview.version === '' ? '' : ` (version ${preview.version})`;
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
          {(preview === null || rows.length > 0) && (
            <BusyButton className="btn btn-primary" disabled={count === 0} busyText="Copying…" onClick={apply}>
              {count === 0 ? 'Copy' : `Copy ${settingsCount(count)}`}
            </BusyButton>
          )}
        </>
      }
    >
      {(preview === null || rows.length > 0) && <p className="text-muted">This PC takes the values of {device.name} for each group that you pick. Paths, programs, ports, and the permission mode stay as they are.</p>}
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
        <div data-testid="copy-settings-groups" className="flex flex-col">
          {rows.map((group) => {
            const open = folds.has(group.group);
            return (
              <div key={group.group} role="group" aria-label={group.name} className="copy-group">
                <div className="flex min-w-0 items-center gap-2">
                  <Checkbox label={`Copy ${group.name}`} checked={!off.has(group.group)} onChange={() => setOff((current) => toggle(current, group.group))} className="min-w-0 flex-1 text-text">
                    <span className="min-w-0 truncate">{group.name}</span>
                  </Checkbox>
                  <button type="button" aria-expanded={open} aria-label={`Show the changes of ${group.name}`} className="btn btn-plain h-7 flex-none gap-1.5 px-2 text-sm text-muted" onClick={() => setFolds((current) => toggle(current, group.group))}>
                    {countOf(group.changes.length, 'change')}
                    <Icon name="down" className={`size-3 ${open ? 'rotate-180' : ''}`} />
                  </button>
                </div>
                {open && (
                  <ul className="copy-changes">
                    {group.changes.map((change) => (
                      <li key={change.id}>
                        <span className="text-muted">{change.name}</span>
                        <span className="copy-values">
                          <span className="font-mono text-faint" title={`This PC now: ${change.here}`}>
                            {change.here}
                          </span>
                          <span className="flex-none text-faint">→</span>
                          <span className="font-mono text-text" title={`${device.name}: ${change.there}`}>
                            {change.there}
                          </span>
                        </span>
                        {change.lines?.map((line) => (
                          <span key={line} className="col-span-full truncate text-faint" title={line}>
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
          {rows.length > 0 && same.length > 0 && <p className="pt-3 text-sm text-faint">Already the same: {same.map((group) => group.name).join('; ')}.</p>}
          <p className={rows.length > 0 ? 'pt-1 text-sm text-faint' : 'text-muted'}>
            {rows.length > 0 ? `${settingsCount(differing)} ${differing === 1 ? 'differs' : 'differ'} from ${device.name}${version}.` : `There is nothing to copy. This PC and ${device.name}${version} have the same settings.`}
            {preview.dropped > 0 ? ` ${settingsCount(preview.dropped)} of ${device.name} ${preview.dropped === 1 ? 'does' : 'do'} not fit this version and ${preview.dropped === 1 ? 'stays' : 'stay'} out.` : ''}
          </p>
        </div>
      )}
    </Dialog>
  );
}

export function CopySettingsButton({ device, copy }: { device: { deviceId: string; name: string; online: boolean }; copy: SettingsCopy }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button type="button" disabled={!device.online} title={device.online ? `Copy the settings of ${device.name} to this PC, with a preview and an undo` : `${device.name} is offline`} className="btn btn-secondary h-7 min-w-0 px-3" onClick={() => setOpen(true)}>
        <span className="min-w-0 truncate">{`Copy settings from ${device.name}…`}</span>
      </button>
      {open && <CopySettingsDialog device={device} copy={copy} onClose={() => setOpen(false)} />}
    </>
  );
}
