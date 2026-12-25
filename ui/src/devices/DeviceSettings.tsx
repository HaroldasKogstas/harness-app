import { use, useState, type ReactNode } from 'react';
import { Switch } from '../controls.tsx';
import { Wait } from '../Wait.tsx';
import { IconPick, LinkState, LocalOnly, NameField, kindName } from './DevicesPage.tsx';
import { DeviceIcon } from './icons.tsx';
import { CopySettingsButton, type SettingsCopy } from './CopySettings.tsx';
import { matchesFilter, SettingRow, SettingsFilter, SettingWords } from '../SettingRow.tsx';
import { useHandheld } from '../compact/mode.ts';
import { ShareDialog } from './ShareSwitches.tsx';
import { deviceParts, differing, globalShare, shareTexts } from './shares.ts';
import { awayFrom, type DeviceRequest, type DeviceSend, type DevicesState } from './state.ts';
import { shareClasses, type Shares } from '@harness/protocol/devices';
import { syncGroups, syncOn, syncTexts, withSyncGroup } from '@harness/protocol/settings-sync';
import { ownGroups, ownGroupsOf, ownSwitches, ownTexts, type OwnGroup } from '@harness/protocol/own-view';

function Part({ title, note, testid, children }: { title: string; note?: ReactNode; testid?: string; children: ReactNode }) {
  const filter = use(SettingsFilter);
  const whole = matchesFilter(`${title} ${use(SettingWords)[title] ?? ''}`, filter);
  return (
    <div data-testid={testid} {...(whole ? {} : { 'data-part': '' })} className="settings-part">
      <h3 className="setting-part">{title}</h3>
      {whole && note !== undefined && <p className="setting-line">{note}</p>}
      <SettingsFilter value={whole ? '' : filter}>{children}</SettingsFilter>
    </div>
  );
}

function OwnViewEnd() {
  if (use(SettingsFilter) !== '') return null;
  return <p className="setting-line pt-2">Always the same on each Device: Sessions, Projects, Drafts, Prompts, unread marks, defaults of new Sessions, Prompt templates, and helpers.</p>;
}

function OwnViewSection({ ownView, phone, onOwnView }: { ownView: Readonly<Record<string, boolean>>; phone: boolean; onOwnView(ownView: Record<string, boolean>): void }) {
  const groups = ownGroupsOf(ownView);
  const change = (group: OwnGroup, on: boolean): void => onOwnView(ownSwitches(ownGroups.filter((item) => (item === group ? on : groups.includes(item)))));
  return (
    <Part title={deviceParts.own} testid="own-view" note={phone ? 'What this phone keeps for itself. A switch that is off follows the PC.' : 'What stays as on this PC while it shows another Device. A switch that is off follows the other Device.'}>
      {ownGroups.map((group) => {
        const on = groups.includes(group);
        return (
          <SettingRow key={group} name={ownTexts[group].name} desk={group === 'zoom'} changed={!on} onReset={() => change(group, true)} note={ownTexts[group].line}>
            <Switch label={`Own ${ownTexts[group].name}`} checked={on} onChange={(next) => change(group, next)} />
          </SettingRow>
        );
      })}
      <OwnViewEnd />
    </Part>
  );
}

function SyncSection({ sync, off, onSync }: { sync: Readonly<Record<string, boolean>>; off: boolean; onSync(sync: Record<string, boolean>): void }) {
  return (
    <Part title={deviceParts.sync} testid="sync-settings" note="A change here also changes your other PCs. A PC that is off gets the change when it comes back.">
      {syncGroups.map((group) => {
        const on = syncOn(sync, group);
        const normal = syncOn({}, group);
        return (
          <SettingRow key={group} name={syncTexts[group].name} changed={on !== normal} onReset={() => onSync(withSyncGroup(sync, group, normal))} note={syncTexts[group].line}>
            <Switch label={`Same on all PCs: ${syncTexts[group].name}`} checked={on} disabled={off} onChange={(next) => onSync(withSyncGroup(sync, group, next))} />
          </SettingRow>
        );
      })}
    </Part>
  );
}

export function DeviceSettings({ state, shares, ownColor, promptsFromDevices, alertsFromDevices, agentsReach = true, send, request, onPrompts, onAlerts, onAgentsReach, onOpenPage, copy, ownView = {}, onOwnView, sync = {}, onSync }: { state: DevicesState; shares: Shares; ownColor: string | null; promptsFromDevices: boolean; alertsFromDevices: boolean; agentsReach?: boolean; send: DeviceSend; request: DeviceRequest; onPrompts(on: boolean): void; onAlerts(on: boolean): void; onAgentsReach?(on: boolean): void; onOpenPage(): void; copy?: SettingsCopy; ownView?: Readonly<Record<string, boolean>>; onOwnView?: ((ownView: Record<string, boolean>) => void) | undefined; sync?: Readonly<Record<string, boolean>>; onSync?(sync: Record<string, boolean>): void }) {
  const view = state.view;
  const [openDevice, setOpenDevice] = useState<string | null>(null);
  const update = (change: { name?: string; icon?: string; color?: string | null }): void => void request((id) => ({ type: 'device-update', id, deviceId: 'self', ...change })).catch(() => {});
  const setShare = (share: (typeof shareClasses)[number], on: boolean): void => {
    const next: Shares = { ...shares };
    if (on) delete next[share];
    else next[share] = false;
    send({ type: 'devices-shares', shares: next });
  };
  const paired = view?.devices.filter((device) => device.state === 'trusted') ?? [];
  const pcs = paired.filter((device) => device.kind === 'pc');
  const opened = paired.find((device) => device.deviceId === openDevice);
  const away = awayFrom(state);
  const handheld = useHandheld();
  const all = use(SettingsFilter) === '';
  const own = onOwnView === undefined ? null : <OwnViewSection ownView={ownView} phone={away !== null} onOwnView={onOwnView} />;
  return (
    <div data-testid="device-settings" className="flex flex-col gap-[22px]">
      <div {...(all || away !== null ? {} : { 'data-part': '' })} className="settings-part">
        {all && (
          <p className="setting-line">
            <button type="button" className="text-acc2 hover:underline" onClick={onOpenPage}>
              Open the Devices page
            </button>{' '}
            to add a Device or to remove one.
          </p>
        )}
        {away !== null && (
          <div className="setting-line">
            <LocalOnly>These settings belong to {away}. Change them there. Here you can change only what this Device keeps for itself.</LocalOnly>
          </div>
        )}
        {view === null ? (
          <Wait text="Reading the Devices…" className="setting-line" />
        ) : view.small === true ? null : (
          <>
            <SettingRow name="Device link" changed={view.link.enabled} note={<LinkState view={view.link} />}>
              <Switch label="Device link" checked={view.link.enabled} disabled={away !== null} onChange={(on) => send({ type: 'devices-enable', on })} />
            </SettingRow>
            {away === null && (
              <>
                <SettingRow name="Device name" setting="deviceLooks">
                  <NameField name={view.self.name} onName={(name) => update({ name })} className="chip w-56 min-w-0" />
                </SettingRow>
                <SettingRow name="Device icon" setting="deviceLooks">
                  <IconPick icon={view.self.icon} color={view.self.color} picked={ownColor} kind={view.self.kind} seed={view.self.deviceId} size={28} title="Pick the icon and the color of this Device" onIcon={(icon) => update({ icon })} onColor={(color) => update({ color })} />
                </SettingRow>
              </>
            )}
          </>
        )}
      </div>
      {away !== null && own}
      {(away === null || !handheld) && (
        <>
          <Part title={deviceParts.others}>
            <SettingRow name="Arrow Up shows the Prompts of my other Devices" changed={!promptsFromDevices} onReset={() => onPrompts(true)} note="The sent Prompts and the Drafts of each Device that shares its Prompts.">
              <Switch label="Arrow Up shows the Prompts of my other Devices" checked={promptsFromDevices} disabled={away !== null} onChange={onPrompts} />
            </SettingRow>
            <SettingRow name="Alerts from the other Devices" changed={!alertsFromDevices} onReset={() => onAlerts(true)} note="You also hear and see here when a Session on another PC needs you.">
              <Switch label="Alerts from the other Devices" checked={alertsFromDevices} disabled={away !== null} onChange={onAlerts} />
            </SettingRow>
            <SettingRow name="Agents on this PC can use my other PCs" changed={!agentsReach} onReset={() => onAgentsReach?.(true)} note="They can read, prompt, and start Sessions on each PC that shares its Agents.">
              <Switch label="Agents on this PC can use my other PCs" checked={agentsReach} disabled={away !== null} onChange={(on) => onAgentsReach?.(on)} />
            </SettingRow>
          </Part>
          <Part title={deviceParts.shares} note="Each switch counts for every Device. The button of a Device below changes a switch for that Device only.">
            {shareClasses.map((share) => {
              const on = globalShare(shares, share);
              return (
                <SettingRow key={share} name={shareTexts[share].name} changed={!on} onReset={() => setShare(share, true)} note={shareTexts[share].line}>
                  <Switch label={`Share ${shareTexts[share].name}`} checked={on} disabled={away !== null} onChange={(next) => setShare(share, next)} />
                </SettingRow>
              );
            })}
          </Part>
          {paired.length > 0 && (
            <Part title={deviceParts.one}>
              {paired.map((device) => {
                const changed = differing(device.custom);
                return (
                  <SettingRow
                    key={device.deviceId}
                    name={device.name}
                    changed={changed.length > 0}
                    {...(away === null ? { onReset: () => void request((id) => ({ type: 'device-update', id, deviceId: device.deviceId, shares: null })).catch(() => {}) } : {})}
                    note={changed.length === 0 ? `${kindName(device.kind)}, uses the switches above` : `${kindName(device.kind)}, own switches: ${changed.map((share) => `${shareTexts[share].name} ${device.custom[share] === true ? 'on' : 'off'}`).join(', ')}`}
                  >
                    <button type="button" aria-haspopup="dialog" disabled={away !== null} className="btn btn-secondary h-7 px-3" onClick={() => setOpenDevice(device.deviceId)}>
                      Change…
                    </button>
                  </SettingRow>
                );
              })}
            </Part>
          )}
          {opened !== undefined && away === null && <ShareDialog device={opened} global={shares} onChange={(next) => request((id) => ({ type: 'device-update', id, deviceId: opened.deviceId, shares: next }))} onClose={() => setOpenDevice(null)} />}
          {onSync !== undefined && <SyncSection sync={sync} off={away !== null} onSync={onSync} />}
        </>
      )}
      {away === null && own}
      {away === null && copy !== undefined && pcs.length > 0 && (
        <Part title={deviceParts.copy} note="Pick the groups, see each change, and undo the last copy.">
          {pcs.map((device) => (
            <div key={device.deviceId} className="setting-line flex items-center gap-2.5 py-1">
              <DeviceIcon icon={device.icon} color={device.color} kind={device.kind} seed={device.deviceId} size={22} tile offline={!device.online} />
              <CopySettingsButton device={device} copy={copy} />
            </div>
          ))}
        </Part>
      )}
    </div>
  );
}
