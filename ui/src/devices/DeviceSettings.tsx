import { useState, type ReactNode } from 'react';
import { Switch } from '../controls.tsx';
import { Icon } from '../icons.tsx';
import { IconPick, LinkState, LocalOnly, NameField, kindName } from './DevicesPage.tsx';
import { DeviceIcon } from './icons.tsx';
import { CopySettingsButton, type SettingsCopy } from './CopySettings.tsx';
import { ShareSwitches } from './ShareSwitches.tsx';
import { differing, globalShare, shareTexts } from './shares.ts';
import { awayFrom, type DeviceRequest, type DeviceSend, type DevicesState } from './state.ts';
import { shareClasses, type Shares } from '@harness/protocol/devices';
import { ownGroups, ownGroupsOf, ownSwitches, ownTexts, type OwnGroup } from '@harness/protocol/own-view';

function Row({ name, changed = false, children }: { name: string; changed?: boolean; children: ReactNode }) {
  return (
    <div role="group" aria-label={name} data-changed={String(changed)} className={`@container border-l-2 py-1.5 pl-3 ${changed ? 'border-acc' : 'border-transparent'}`}>
      <div className="setting-row">
        <span className="setting-label">{name}</span>
        <span className="setting-control">{children}</span>
      </div>
    </div>
  );
}

function OwnViewSection({ ownView, phone, onOwnView }: { ownView: Readonly<Record<string, boolean>>; phone: boolean; onOwnView(ownView: Record<string, boolean>): void }) {
  const groups = ownGroupsOf(ownView);
  const change = (group: OwnGroup, on: boolean): void => onOwnView(ownSwitches(ownGroups.filter((item) => (item === group ? on : groups.includes(item)))));
  return (
    <div data-testid="own-view" className="flex flex-col gap-1">
      <h3 className="pt-4 pb-1 pl-3 text-[12.5px] font-semibold">Own view of each Device</h3>
      <p className="pb-1 pl-3 text-muted">{phone ? 'On this phone, these parts are its own. A switch that is off follows the PC.' : 'When this PC shows another Device, these parts follow this PC. A switch that is off follows the other Device.'}</p>
      {ownGroups.map((group) => {
        const on = groups.includes(group);
        return (
          <Row key={group} name={ownTexts[group].name} changed={!on}>
            <Switch label={`Own ${ownTexts[group].name}`} checked={on} onChange={(next) => change(group, next)} />
            <span className="text-muted">{ownTexts[group].line}</span>
          </Row>
        );
      })}
      <p className="pt-1 pl-3 text-muted">Always shared: Sessions, Projects, Drafts, Prompts, unread marks, defaults of new Sessions, Prompt templates, and helpers.</p>
    </div>
  );
}

export function DeviceSettings({ state, shares, ownColor, promptsFromDevices, alertsFromDevices, send, request, onPrompts, onAlerts, onOpenPage, copy, ownView = {}, onOwnView }: { state: DevicesState; shares: Shares; ownColor: string | null; promptsFromDevices: boolean; alertsFromDevices: boolean; send: DeviceSend; request: DeviceRequest; onPrompts(on: boolean): void; onAlerts(on: boolean): void; onOpenPage(): void; copy?: SettingsCopy; ownView?: Readonly<Record<string, boolean>>; onOwnView?: ((ownView: Record<string, boolean>) => void) | undefined }) {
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
  const away = awayFrom(state);
  return (
    <div data-testid="device-settings" className="flex flex-col gap-1">
      <p className="pb-2 pl-3 text-muted">
        What this Device gives to your other Devices. Each share is on until you turn it off.{' '}
        <button type="button" className="text-acc2 hover:underline" onClick={onOpenPage}>
          Open the Devices page
        </button>
      </p>
      {away !== null && (
        <div className="pb-2 pl-3">
          <LocalOnly device={away} />
        </div>
      )}
      {view === null ? (
        <p className="pl-3 text-muted">Reading the Devices…</p>
      ) : (
        <>
          <Row name="Device link" changed={view.link.enabled}>
            <Switch label="Device link" checked={view.link.enabled} disabled={away !== null} onChange={(on) => send({ type: 'devices-enable', on })} />
            <span className="text-[12.5px]">
              <LinkState view={view.link} />
            </span>
          </Row>
          <Row name="Device name">
            <NameField name={view.self.name} onName={(name) => update({ name })} />
          </Row>
          <Row name="Device icon">
            <IconPick icon={view.self.icon} color={view.self.color} picked={ownColor} kind={view.self.kind} seed={view.self.deviceId} size={34} title="Pick the icon and the color of this Device" onIcon={(icon) => update({ icon })} onColor={(color) => update({ color })} />
          </Row>
        </>
      )}
      <Row name="Arrow Up shows the Prompts of my other Devices" changed={!promptsFromDevices}>
        <Switch label="Arrow Up shows the Prompts of my other Devices" checked={promptsFromDevices} disabled={away !== null} onChange={onPrompts} />
        <span className="text-muted">Arrow Up in the Prompt box also shows the sent Prompts and the Drafts of your other Devices, when they share Prompts.</span>
      </Row>
      <Row name="Alerts from the other Devices" changed={!alertsFromDevices}>
        <Switch label="Alerts from the other Devices" checked={alertsFromDevices} disabled={away !== null} onChange={onAlerts} />
        <span className="text-muted">When a Session on another PC needs you or finishes, this PC plays the sound and shows the Windows notification, when that PC shares its Sessions.</span>
      </Row>
      {onOwnView !== undefined && <OwnViewSection ownView={ownView} phone={away !== null} onOwnView={onOwnView} />}
      <h3 className="pt-4 pb-1 pl-3 text-[12.5px] font-semibold">Shares for each paired Device</h3>
      {shareClasses.map((share) => {
        const on = globalShare(shares, share);
        return (
          <Row key={share} name={shareTexts[share].name} changed={!on}>
            <Switch label={`Share ${shareTexts[share].name}`} checked={on} disabled={away !== null} onChange={(next) => setShare(share, next)} />
            <span className="text-muted">{shareTexts[share].line}</span>
          </Row>
        );
      })}
      <h3 className="pt-4 pb-1 pl-3 text-[12.5px] font-semibold">Switches that differ for one Device</h3>
      {paired.length === 0 && <p className="pl-3 text-muted">No Device is paired.</p>}
      {paired.map((device) => {
        const changed = differing(device.custom);
        const open = openDevice === device.deviceId;
        return (
          <div key={device.deviceId} role="group" aria-label={device.name} className={`border-l-2 py-1.5 pl-3 ${changed.length > 0 ? 'border-acc' : 'border-transparent'}`}>
            <div className="flex flex-wrap items-center gap-2.5">
              <DeviceIcon icon={device.icon} color={device.color} kind={device.kind} seed={device.deviceId} size={22} tile offline={!device.online} />
              <span className="min-w-40 text-text">{device.name}</span>
              <span className="flair">{kindName(device.kind)}</span>
              <span className="min-w-0 flex-1 text-[12px] text-muted">{changed.length === 0 ? 'Uses the shares above.' : changed.map((share) => `${shareTexts[share].name} ${device.custom[share] === true ? 'on' : 'off'}`).join(', ')}</span>
              <button type="button" aria-expanded={open} disabled={away !== null} className="btn btn-plain h-7 gap-1.5 border-line px-2.5 text-[12px]" onClick={() => setOpenDevice(open ? null : device.deviceId)}>
                Change
                <Icon name="down" className={`size-3 ${open ? 'rotate-180' : ''}`} />
              </button>
            </div>
            {open && away === null && (
              <div className="max-w-[640px] pt-2 pl-8">
                <ShareSwitches global={shares} own={device.custom} kind={device.kind} name={device.name} onChange={(next) => request((id) => ({ type: 'device-update', id, deviceId: device.deviceId, shares: next }))} />
              </div>
            )}
          </div>
        );
      })}
      {away === null && copy !== undefined && (
        <>
          <h3 className="pt-4 pb-1 pl-3 text-[12.5px] font-semibold">Copy settings from another PC</h3>
          <p className="pb-1 pl-3 text-muted">Make this PC look and behave like another PC: pick the groups, see each change, and undo the last copy.</p>
          {paired.filter((device) => device.kind === 'pc').length === 0 && <p className="pl-3 text-muted">No PC is paired.</p>}
          {paired
            .filter((device) => device.kind === 'pc')
            .map((device) => (
              <div key={device.deviceId} className="flex items-center gap-2.5 py-1 pl-3">
                <DeviceIcon icon={device.icon} color={device.color} kind={device.kind} seed={device.deviceId} size={22} tile offline={!device.online} />
                <CopySettingsButton device={device} copy={copy} />
              </div>
            ))}
        </>
      )}
    </div>
  );
}
