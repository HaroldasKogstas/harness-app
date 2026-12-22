import { useCallback, useEffect, useRef, useState, type ReactNode, type RefObject } from 'react';
import { compareTextLoose } from '@harness/protocol/list-sort';
import { day as dayOf } from '@harness/protocol/when';
import { Switch } from '../controls.tsx';
import { Dialog } from '../Dialog.tsx';
import { Icon } from '../icons.tsx';
import { useDismiss } from '../SessionMenu.tsx';
import { useInside, zoomOf } from '../float.ts';
import { Spinner } from '../Spinner.tsx';
import { BusyButton } from '../Wait.tsx';
import { DeviceIcon, DeviceIconPicker, DevicesGlyph } from './icons.tsx';
import { CopySettingsButton, type SettingsCopy } from './CopySettings.tsx';
import { QrCode } from './QrCode.tsx';
import { ShareSwitches } from './ShareSwitches.tsx';
import { differing } from './shares.ts';
import { awayFrom, type DeviceRequest, type DeviceSend, type DevicesState } from './state.ts';
import { distrustText, pairingCode, type DeviceKind, type DeviceView, type DevicesView, type Shares } from '@harness/protocol/devices';

const second = 1000;
const minute = 60 * second;
const hour = 60 * minute;
const day = 24 * hour;

export function seenText(time: number | null, now: number): string {
  if (time === null) return 'Never seen';
  const ago = Math.max(0, now - time);
  if (ago < minute) return 'Seen just now';
  if (ago < hour) return `Seen ${Math.floor(ago / minute)} min ago`;
  if (ago < day) return `Seen ${Math.floor(ago / hour)} h ago`;
  if (ago < 30 * day) return `Seen ${Math.floor(ago / day)} d ago`;
  return `Seen ${dayOf(time)}`;
}

export const kindName = (kind: DeviceKind): string => (kind === 'phone' ? 'Phone' : 'PC');

function useTicker(on: boolean, every = second): number {
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    if (!on) return;
    setNow(Date.now());
    const timer = setInterval(() => setNow(Date.now()), every);
    return () => clearInterval(timer);
  }, [on, every]);
  return now;
}

const label = 'font-mono text-[10.5px] tracking-[0.06em] text-faint uppercase';

function Section({ title, count, aside, children }: { title: string; count?: number; aside?: ReactNode; children: ReactNode }) {
  return (
    <section aria-label={title} className="flex flex-col gap-2.5">
      <div className="flex items-center gap-2">
        <h2 className="text-[13px] font-semibold">{title}</h2>
        {count !== undefined && <span className="font-mono text-[11px] text-faint">{count}</span>}
        <span className="h-px flex-1 bg-line" />
        {aside}
      </div>
      {children}
    </section>
  );
}

function OnlineMark({ online, lastSeen, now }: { online: boolean; lastSeen: number | null; now: number }) {
  return (
    <span data-testid="device-online" className={`inline-flex items-center gap-1.5 ${online ? 'text-green' : 'text-faint'}`}>
      <span className={`size-[7px] rounded-full ${online ? 'bg-green shadow-[0_0_8px_var(--green)]' : 'border border-faint'}`} />
      {online ? 'Online' : seenText(lastSeen, now)}
    </span>
  );
}

export function IconPick({ icon, color, picked = color, kind, seed, size, onIcon, onColor, title }: { icon: string; color: string | null; picked?: string | null; kind: DeviceKind; seed: string; size: number; title: string; onIcon(icon: string): void; onColor(color: string | null): void }) {
  const [open, setOpen] = useState(false);
  const opener = useRef<HTMLButtonElement>(null);
  const close = useCallback(() => setOpen(false), []);
  return (
    <span className="relative flex-none">
      <button ref={opener} type="button" aria-label={title} title={title} aria-expanded={open} onClick={() => setOpen((value) => !value)} className="group grid place-items-center rounded-[3px] outline-offset-2">
        <DeviceIcon icon={icon} color={color} kind={kind} seed={seed} size={size} tile />
        <span className="absolute -right-1 -bottom-1 grid size-[18px] place-items-center rounded-full border border-line2 bg-raised text-muted opacity-0 group-hover:opacity-100 group-focus-visible:opacity-100">
          <Icon name="edit" className="size-2.5" />
        </span>
      </button>
      {open && <IconPopover icon={icon} color={picked} kind={kind} seed={seed} opener={opener} onIcon={onIcon} onColor={onColor} onClose={close} />}
    </span>
  );
}

function IconPopover({ icon, color, kind, seed, opener, onIcon, onColor, onClose }: { icon: string; color: string | null; kind: DeviceKind; seed: string; opener: RefObject<HTMLButtonElement | null>; onIcon(icon: string): void; onColor(color: string | null): void; onClose(): void }) {
  const { box, ref } = useDismiss(onClose, { opener });
  useInside(box);
  const at = opener.current?.getBoundingClientRect();
  const zoom = opener.current === null ? 1 : zoomOf(opener.current);
  return (
    <div ref={ref} role="dialog" aria-label="Icon and color" style={{ top: ((at?.bottom ?? 0) + 6) / zoom, left: (at?.left ?? 0) / zoom }} className="fixed z-50 flex w-[340px] flex-col gap-2 overflow-y-auto rounded-[3px] border border-line2 bg-raised p-3 text-[12.5px] shadow-[var(--shadow-float)]">
      <DeviceIconPicker icon={icon} color={color} seed={seed} kind={kind} onIcon={onIcon} onColor={onColor} />
    </div>
  );
}

export function NameField({ name, onName }: { name: string; onName(name: string): void }) {
  const [text, setText] = useState(name);
  const [typing, setTyping] = useState(false);
  const shown = typing ? text : name;
  const commit = (): void => {
    setTyping(false);
    const clean = text.trim();
    if (clean !== '' && clean !== name) onName(clean);
  };
  return (
    <input
      aria-label="Device name"
      maxLength={40}
      spellCheck={false}
      value={shown}
      onFocus={() => {
        setText(name);
        setTyping(true);
      }}
      onChange={(event) => setText(event.target.value)}
      onBlur={commit}
      onKeyDown={(event) => {
        if (event.key === 'Enter') event.currentTarget.blur();
        if (event.key === 'Escape') {
          event.preventDefault();
          setText(name);
          setTyping(false);
          event.currentTarget.blur();
        }
      }}
      data-keeps-esc
      className="h-[30px] w-64 min-w-0 rounded-[3px] border border-transparent bg-transparent px-1.5 text-[17px] font-semibold text-text outline-none hover:border-line2 focus:border-acc-line focus:bg-field"
    />
  );
}

export function LinkState({ view }: { view: DevicesView['link'] }) {
  if (view.state === 'starting')
    return (
      <span role="status" className="flex items-center gap-2 text-muted">
        <Spinner /> {view.note ?? 'Starting the device link…'}
      </span>
    );
  if (view.state === 'error')
    return (
      <span role="alert" className="min-w-0 text-red">
        It could not start: {view.error ?? 'an unknown fault.'}
      </span>
    );
  if (view.state === 'on')
    return (
      <span className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1">
        <span className="text-green">On.</span>
        <span className="text-muted">Your paired Devices reach this PC at</span>
        <span data-testid="device-origin" className="min-w-0 truncate rounded-[2px] border border-line2 bg-well px-1.5 font-mono text-[11.5px] text-text select-text">
          {view.origin ?? 'an unknown address'}
        </span>
      </span>
    );
  return <span className="text-muted">Off. No other Device can reach this PC, and this PC shows no Sessions of other Devices.</span>;
}

export function LocalOnly({ device }: { device: string }) {
  return <p data-testid="local-only" className="text-[12px] text-faint">Do this on {device} itself.</p>;
}

function SmallDevices({ view }: { view: DevicesView }) {
  return (
    <div data-testid="devices-small" className="flex min-h-0 flex-1 flex-col gap-4 overflow-y-auto p-6">
      <h1 className="text-xl">Devices</h1>
      <div className="pane flex flex-col gap-3 p-4">
        {[{ ...view.self, online: true }, ...view.devices].map((device) => (
          <div key={device.deviceId} className="flex min-w-0 items-center gap-3">
            <DeviceIcon icon={device.icon} color={device.color} kind={device.kind} seed={device.deviceId} size={30} tile offline={!device.online} />
            <span className="min-w-0 flex-1 truncate text-text">{device.name}</span>
            <span className="text-muted">{device.online ? 'Online' : 'Offline'}</span>
          </div>
        ))}
      </div>
      <p className="max-w-[60ch] text-muted">This Device cannot approve, remove, or rename Devices. To change that, open the Devices page on {view.self.name} and turn on the share Devices for this Device.</p>
    </div>
  );
}

function ThisDevice({ view, ownColor, away, send, request }: { view: DevicesView; ownColor: string | null; away: string | null; send: DeviceSend; request: DeviceRequest }) {
  const self = view.self;
  const update = (change: { name?: string; icon?: string; color?: string | null }): void => void request((id) => ({ type: 'device-update', id, deviceId: 'self', ...change })).catch(() => {});
  return (
    <div data-testid="this-device" className="pane flex flex-col gap-4 p-4">
      <div className="flex items-center gap-4">
        <IconPick icon={self.icon} color={self.color} picked={ownColor} kind={self.kind} seed={self.deviceId} size={56} title="Pick the icon and the color of this Device" onIcon={(icon) => update({ icon })} onColor={(color) => update({ color })} />
        <div className="flex min-w-0 flex-1 flex-col gap-1">
          <NameField name={self.name} onName={(name) => update({ name })} />
          <span className="flex flex-wrap items-center gap-x-3 gap-y-1 px-1.5 text-[12px] text-faint">
            <span>{kindName(self.kind)} · this Device</span>
            <span className="font-mono text-[11px]" title="The Device ID">
              {self.deviceId.slice(0, 8)}
            </span>
          </span>
        </div>
      </div>
      <div className="flex items-center gap-3 border-t border-line pt-3">
        <Switch label="Device link" checked={view.link.enabled} disabled={away !== null} onChange={(on) => send({ type: 'devices-enable', on })}>
          <span className="font-semibold text-text">Device link</span>
        </Switch>
        <span className="min-w-0 flex-1 text-[12.5px]">
          <LinkState view={view.link} />
        </span>
      </div>
      {away !== null && <LocalOnly device={away} />}
    </div>
  );
}

type Fault = { title: string; text: string };

const problemTexts: Record<NonNullable<DevicesView['tailnet']['problem']>, Fault> = {
  'not-installed': { title: 'Tailscale is not installed on this PC.', text: 'The Devices talk only through Tailscale, a private network of your own devices. Install Tailscale, sign in with the same account on each Device, and turn on the device link again.' },
  'not-running': { title: 'Tailscale does not run.', text: 'Start Tailscale and sign in. Then turn on the device link again.' },
  'logged-out': { title: 'Tailscale is signed out.', text: 'Open Tailscale and sign in with the account of your other Devices. Then turn on the device link again.' },
  'no-https': { title: 'HTTPS certificates are off in your tailnet.', text: 'Open the DNS page of the Tailscale admin console, and turn on HTTPS Certificates. The device link uses them for its private HTTPS address.' },
  error: { title: 'Tailscale gave an error.', text: 'Make sure that Tailscale runs and that you are signed in, and then refresh this page.' },
};

export function faultsOf(view: DevicesView): Fault[] {
  const tailnet = view.tailnet;
  const problem = tailnet.problem ?? (!tailnet.installed ? 'not-installed' : !tailnet.running ? 'not-running' : !tailnet.https ? 'no-https' : null);
  return problem === null ? [] : [problemTexts[problem]];
}

function Faults({ faults }: { faults: readonly Fault[] }) {
  if (faults.length === 0) return null;
  return (
    <div className="flex flex-col gap-2">
      {faults.map((fault) => (
        <div key={fault.title} role="alert" data-testid="device-fault" className="flex gap-3 rounded-[3px] border border-red/40 bg-red/[.06] px-3.5 py-2.5">
          <span className="pt-0.5 text-red">
            <Icon name="alert" className="size-4" />
          </span>
          <span className="flex min-w-0 flex-col gap-0.5">
            <span className="font-semibold text-text">{fault.title}</span>
            <span className="text-muted">{fault.text}</span>
          </span>
        </div>
      ))}
    </div>
  );
}

function RemoveDialog({ device, onRemove, onClose }: { device: DeviceView; onRemove(): Promise<void>; onClose(): void }) {
  return (
    <Dialog
      title={`Remove ${device.name}?`}
      onClose={onClose}
      footer={
        <>
          <button type="button" className="btn btn-secondary" onClick={onClose}>
            Cancel
          </button>
          <BusyButton className="btn border-red text-red" busyText="Removing…" onClick={() => onRemove().then(onClose)}>
            Remove
          </BusyButton>
        </>
      }
    >
      <p className="text-muted">
        {device.name} loses all access to this PC at once: each remote window and each link of it ends. Your other PCs remove it too. To use it again, pair it again with a new pairing code.
      </p>
    </Dialog>
  );
}

const justLeft = (lastSeen: number | null): boolean => lastSeen !== null && Date.now() - lastSeen < 10 * second;

function DeviceCard({ device, shares, now, linkOn, away, opens, send, request, copy, onFiles }: { device: DeviceView; shares: Shares; now: number; linkOn: boolean; away: string | null; opens: boolean; send: DeviceSend; request: DeviceRequest; copy?: SettingsCopy; onFiles?(device: string): void }) {
  const [sharesOpen, setSharesOpen] = useState(false);
  const [removing, setRemoving] = useState(false);
  const pending = device.state === 'pending';
  const update = (change: { icon?: string; color?: string | null; shares?: Shares | null }): Promise<void> => request((id) => ({ type: 'device-update', id, deviceId: device.deviceId, ...change }));
  const changed = differing(device.custom).length;
  const facts = [device.version === null ? null : `v${device.version}`, device.kind === 'pc' ? `${device.sessions} ${device.sessions === 1 ? 'Session' : 'Sessions'}` : null, `paired ${dayOf(device.addedAt)}`].filter((fact) => fact !== null);
  return (
    <article aria-label={device.name} data-testid="device-card" data-device={device.deviceId} className={`pane flex flex-col gap-3 p-3.5 ${pending ? 'edge' : ''} ${!device.online && !pending ? 'opacity-90' : ''}`}>
      <div className="flex items-start gap-3">
        <IconPick icon={device.icon} color={device.color} kind={device.kind} seed={device.deviceId} size={44} title={`Pick the icon and the color of ${device.name}`} onIcon={(icon) => void update({ icon }).catch(() => {})} onColor={(color) => void update({ color }).catch(() => {})} />
        <div className="flex min-w-0 flex-1 flex-col gap-1">
          <div className="flex min-w-0 items-center gap-2">
            <span className="min-w-0 truncate text-[14px] font-semibold text-text">{device.name}</span>
            <span className="flair">{kindName(device.kind)}</span>
          </div>
          <span className="text-[12px]">{pending ? <span className="text-acc2">Waits for your approval</span> : <OnlineMark online={device.online} lastSeen={device.lastSeen} now={now} />}</span>
          <span className="truncate font-mono text-[11px] text-faint">{facts.join(' · ')}</span>
        </div>
      </div>
      {pending && device.addedBy !== null && away === null && <p className="text-[12px] text-muted">Your Device {device.addedBy} paired it. It has no access until you approve it here.</p>}
      {!pending && !device.online && linkOn && !(device.trustsThis && justLeft(device.lastSeen)) && <p className="text-[12px] text-faint">{!device.trustsThis ? distrustText(device.name) : device.kind === 'phone' ? 'The Harness app on it is not connected now. The app can be closed, the phone can be off, or the Tailscale app on it is not connected.' : 'It does not answer. It can be off. A VPN program on that PC can also block Tailscale.'}</p>}
      {pending && away !== null && <LocalOnly device={away} />}
      <div className="flex flex-wrap items-center gap-1.5">
        {pending && away !== null ? null : pending ? (
          <BusyButton className="btn btn-primary h-[30px] px-3" busyText="Approving…" onClick={() => request((id) => ({ type: 'device-approve', id, deviceId: device.deviceId }))}>
            Approve
          </BusyButton>
        ) : (
          device.kind === 'pc' &&
          opens && (
            <button type="button" disabled={!device.online} title={device.online ? `Open the whole Harness of ${device.name} in a new Tab` : `${device.name} is offline`} onClick={() => send({ type: 'open-remote', device: device.deviceId, view: 'window' })} className="btn btn-secondary h-[30px] gap-1.5 px-3">
              <DevicesGlyph className="size-3.5" />
              Open
            </button>
          )
        )}
        {!pending && away === null && device.kind === 'phone' && onFiles !== undefined && (
          <button type="button" title={`Open the storage of ${device.name}`} onClick={() => onFiles(device.deviceId)} className="btn btn-secondary h-[30px] gap-1.5 px-3">
            <Icon name="folder" className="size-3.5" />
            Files
          </button>
        )}
        {!pending && away === null && (
          <button type="button" aria-expanded={sharesOpen} onClick={() => setSharesOpen((value) => !value)} className="btn btn-plain h-[30px] gap-1.5 border-line px-3">
            Shares
            <span className="font-mono text-[11px] text-faint">{changed === 0 ? 'default' : `${changed} changed`}</span>
            <Icon name="down" className={`size-3 ${sharesOpen ? 'rotate-180' : ''}`} />
          </button>
        )}
        {!pending && away === null && device.kind === 'pc' && copy !== undefined && <CopySettingsButton short device={device} copy={copy} />}
        <span className="flex-1" />
        <button type="button" onClick={() => setRemoving(true)} className="btn btn-plain h-[30px] px-2.5 text-faint hover:text-red">
          Remove
        </button>
      </div>
      {sharesOpen && !pending && away === null && (
        <div className="border-t border-line pt-2.5">
          <ShareSwitches global={shares} own={device.custom} kind={device.kind} name={device.name} onChange={(next) => update({ shares: next })} />
        </div>
      )}
      {removing && <RemoveDialog device={device} onRemove={() => request((id) => ({ type: 'device-remove', id, deviceId: device.deviceId }))} onClose={() => setRemoving(false)} />}
    </article>
  );
}

function Offer({ view, send, request, now }: { view: DevicesView; send: DeviceSend; request: DeviceRequest; now: number }) {
  const offer = view.offer;
  const linkOn = view.link.state === 'on';
  if (offer === null)
    return (
      <div className="flex flex-col gap-3">
        <p className="text-muted">Show a code here, and type it on the other Device. A code holds for 10 minutes and for one Device.</p>
        <div className="flex flex-wrap gap-2">
          <BusyButton className="btn btn-secondary gap-2" disabled={!linkOn} busyText="Making a code…" onClick={() => request((id) => ({ type: 'device-pair-offer', id, kind: 'pc' }))}>
            <Icon name="plus" className="size-3.5" /> Code for a PC
          </BusyButton>
          <BusyButton className="btn btn-secondary gap-2" disabled={!linkOn} busyText="Making a code…" onClick={() => request((id) => ({ type: 'device-pair-offer', id, kind: 'phone' }))}>
            <Icon name="phone" className="size-3.5" /> Code for a phone
          </BusyButton>
        </div>
        {!linkOn && <p className="text-[12px] text-faint">Turn on the device link first.</p>}
      </div>
    );
  const left = Math.max(0, offer.expires - now);
  if (left === 0)
    return (
      <div data-testid="pairing-offer" className="flex flex-col items-start gap-3">
        <p className="text-muted">The pairing code has expired.</p>
        <div className="flex flex-wrap gap-2">
          <BusyButton className="btn btn-secondary" disabled={!linkOn} busyText="Making a code…" onClick={() => request((id) => ({ type: 'device-pair-offer', id, kind: offer.kind }))}>
            Make a new code
          </BusyButton>
          <button type="button" className="btn btn-plain" onClick={() => send({ type: 'device-pair-cancel' })}>
            Close
          </button>
        </div>
      </div>
    );
  const time = `${Math.floor(left / minute)}:${String(Math.floor((left % minute) / second)).padStart(2, '0')}`;
  return (
    <div data-testid="pairing-offer" className="flex flex-wrap items-start gap-5">
      {offer.kind === 'phone' && offer.phoneUrl !== null && <QrCode text={offer.phoneUrl} size={176} label="QR code for the phone" />}
      <div className="flex min-w-0 flex-1 flex-col gap-2.5">
        <span className={label}>{offer.kind === 'phone' ? 'Pairing code for a phone' : 'Pairing code for a PC'}</span>
        <span data-testid="pairing-code" className="font-mono text-[25px] leading-none font-semibold tracking-[0.08em] whitespace-nowrap text-text select-text">
          {offer.code}
        </span>
        <span className="text-[12px] text-muted">
          Holds for <span className="font-mono text-text">{time}</span>, for one Device.
        </span>
        {offer.kind === 'phone' ? (
          <p className="text-[12px] text-muted">
            Scan the QR code with the camera of the phone. The page that opens gives the app and pairs it with this code. Or open this address on the phone:{' '}
            <span className="font-mono text-[11.5px] break-all text-text select-text">{offer.phoneUrl}</span>
          </p>
        ) : (
          <p className="text-[12px] text-muted">On the other PC, open Devices, find this PC under Join a Device, and type the code.</p>
        )}
        <div>
          <button type="button" className="btn btn-secondary h-[30px] px-3" onClick={() => send({ type: 'device-pair-cancel' })}>
            Cancel the code
          </button>
        </div>
      </div>
    </div>
  );
}

function JoinForm({ origin, request, linkOn, compact = false }: { origin: string | null; request: DeviceRequest; linkOn: boolean; compact?: boolean }) {
  const [address, setAddress] = useState('');
  const [code, setCode] = useState('');
  const [done, setDone] = useState(false);
  const target = origin ?? address.trim();
  const plain = pairingCode(code);
  const ready = linkOn && target !== '' && plain !== null;
  if (done) return <span className="text-[12px] text-green">Paired.</span>;
  return (
    <span className={`flex flex-wrap items-center gap-1.5 ${compact ? '' : 'w-full'}`}>
      {origin === null && <input aria-label="Address of the other PC" placeholder="https://desk-pc.demo-net.ts.net:47811" spellCheck={false} value={address} onChange={(event) => setAddress(event.target.value)} className="chip min-w-0 flex-1 font-mono text-[11.5px]" />}
      <input
        aria-label="Pairing code"
        placeholder="XXXX-XXXX-XXXX"
        spellCheck={false}
        maxLength={14}
        value={code}
        onChange={(event) => setCode(event.target.value.toUpperCase())}
        className="chip w-[150px] font-mono tracking-[0.08em]"
      />
      <BusyButton className="btn btn-secondary h-7 px-3" disabled={!ready} busyText="Joining…" onClick={() => request((id) => ({ type: 'device-pair-join', id, origin: target, code: plain ?? '' })).then(() => setDone(true))}>
        Join
      </BusyButton>
    </span>
  );
}

const osName = (os: string): string => (os === '' ? 'Device' : /^ios$/i.test(os) ? 'iOS' : /^macos$/i.test(os) ? 'macOS' : `${os.slice(0, 1).toUpperCase()}${os.slice(1)}`);

const osIcon = (os: string): string => (/android|ios/i.test(os) ? 'phone' : /mac/i.test(os) ? 'laptop' : 'desktop');

function Tailnet({ view, away, request, now }: { view: DevicesView; away: string | null; request: DeviceRequest; now: number }) {
  const linkOn = view.link.state === 'on';
  const paired = new Set(view.devices.filter((device) => device.state !== 'removed').map((device) => device.deviceId));
  const peers = [...view.tailnet.peers].sort((a, b) => Number(b.harness) - Number(a.harness) || Number(b.online) - Number(a.online));
  return (
    <div className="flex flex-col gap-2">
      {peers.length === 0 && <p className="text-muted">{view.tailnet.running ? 'No other Device is in your tailnet yet.' : 'Start Tailscale to see the Devices of your tailnet.'}</p>}
      {peers.map((peer) => {
        const known = peer.deviceId !== null && paired.has(peer.deviceId);
        return (
          <div key={peer.name} data-testid="tailnet-peer" className="flex min-h-[38px] flex-wrap items-center gap-x-3 gap-y-1.5 rounded-[3px] border border-line px-2.5 py-1.5">
            <DeviceIcon icon={osIcon(peer.os)} color={null} offline={!peer.online} size={16} />
            <span className="flex min-w-0 flex-1 flex-col">
              <span className="truncate text-text">{peer.name}</span>
              <span className="flex gap-2 text-[11.5px] text-faint">
                <span>{osName(peer.os)}</span>
                <OnlineMark online={peer.online} lastSeen={peer.lastSeen} now={now} />
              </span>
            </span>
            {known ? <span className="flair">Paired</span> : peer.harness && peer.origin !== null ? away !== null ? <span className="text-[11.5px] text-faint">Harness</span> : <JoinForm origin={peer.origin} request={request} linkOn={linkOn} compact /> : <span className="text-[11.5px] text-faint">No Harness</span>}
          </div>
        );
      })}
      {away !== null ? (
        <LocalOnly device={away} />
      ) : (
        <details className="group pt-1">
          <summary className="cursor-default text-[12px] text-faint select-none hover:text-muted">Join by address</summary>
          <div className="pt-2">
            <JoinForm origin={null} request={request} linkOn={linkOn} />
          </div>
        </details>
      )}
    </div>
  );
}

export function DevicesPage({ state, shares, ownColor, send, request, onSettings, onFiles, copy }: { state: DevicesState; shares: Shares; ownColor: string | null; send: DeviceSend; request: DeviceRequest; onSettings(): void; onFiles?(device: string): void; copy?: SettingsCopy }) {
  const view = state.view;
  const now = useTicker(view?.offer != null, second);
  const slow = useTicker(view !== null, 30 * second);
  const small = view === null ? state.remote !== null : view.small === true;
  useEffect(() => {
    if (!small) send({ type: 'devices-refresh' });
  }, [send, small]);
  if (view === null)
    return (
      <div className="flex min-h-0 flex-1 flex-col gap-3 p-6">
        <h1 className="text-xl">Devices</h1>
        <p className="flex items-center gap-2 text-muted">
          <Spinner /> Reading the Devices…
        </p>
      </div>
    );
  if (view.small === true) return <SmallDevices view={view} />;
  const shown = view.devices.filter((device) => device.state !== 'removed').sort((a, b) => Number(b.state === 'pending') - Number(a.state === 'pending') || Number(b.online) - Number(a.online) || compareTextLoose(a.name, b.name));
  const linkOn = view.link.state === 'on';
  const away = awayFrom(state);
  return (
    <div data-testid="devices-page" className="flex min-h-0 flex-1 flex-col overflow-y-auto">
      <div className="mx-auto flex w-full max-w-[1120px] flex-col gap-6 p-6">
        <div className="flex items-start gap-3">
          <div className="flex min-w-0 flex-1 flex-col gap-1">
            <h1 className="text-xl">Devices</h1>
            <p className="text-muted">Your PCs and your phone as one private network. Each Device gives the others only what its shares allow.</p>
          </div>
          <button type="button" className="btn btn-plain h-[30px] border-line px-3" onClick={onSettings}>
            <Icon name="gear" /> Shares
          </button>
          <button type="button" aria-label="Refresh" title="Read the state of Tailscale and of each Device again" className="btn btn-plain h-[30px] w-[30px] border-line px-0" onClick={() => send({ type: 'devices-refresh' })}>
            <Icon name="repeat" />
          </button>
        </div>
        <ThisDevice view={view} ownColor={ownColor} away={away} send={send} request={request} />
        <Faults faults={faultsOf(view)} />
        <Section title="My Devices" count={shown.length}>
          {shown.length === 0 ? (
            <p className="text-muted">No Device is paired yet. Show a pairing code below, or join a PC of your tailnet.</p>
          ) : (
            <div className="grid grid-cols-[repeat(auto-fill,minmax(min(330px,100%),1fr))] items-start gap-3">
              {shown.map((device) => (
                <DeviceCard key={device.deviceId} device={device} shares={shares} now={slow} linkOn={linkOn} away={away} opens={state.remote === null || (state.remote.via === null && state.remote.viewer !== device.deviceId)} send={send} request={request} copy={copy} onFiles={onFiles} />
              ))}
            </div>
          )}
        </Section>
        <div className="grid grid-cols-[repeat(auto-fit,minmax(min(380px,100%),1fr))] gap-6">
          <Section title="Add a Device">
            <div className="pane p-4">
              {away === null ? <Offer view={view} send={send} request={request} now={now} /> : <LocalOnly device={away} />}
            </div>
          </Section>
          <Section title="Join a Device" aside={<span className="text-[11.5px] text-faint">Your tailnet</span>}>
            <div className="pane p-3">
              <Tailnet view={view} away={away} request={request} now={slow} />
            </div>
          </Section>
        </div>
      </div>
    </div>
  );
}
