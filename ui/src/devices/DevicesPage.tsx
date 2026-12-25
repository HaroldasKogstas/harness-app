import { useCallback, useEffect, useRef, useState, type ReactNode, type RefObject } from 'react';
import { compareTextLoose } from '@harness/protocol/list-sort';
import { day as dayOf } from '@harness/protocol/when';
import { Switch } from '../controls.tsx';
import { Dialog } from '../Dialog.tsx';
import { Icon } from '../icons.tsx';
import { SessionMenu, useDismiss } from '../SessionMenu.tsx';
import { useInside, zoomOf } from '../float.ts';
import { usePhone } from '../compact/mode.ts';
import { PhoneActions, PhoneTitle } from '../compact/screen.tsx';
import { Sheet } from '../compact/Sheet.tsx';
import { Spinner } from '../Spinner.tsx';
import { BusyButton, Wait } from '../Wait.tsx';
import { DeviceIcon, DeviceIconPicker, DevicesGlyph } from './icons.tsx';
import { CopySettingsDialog, type SettingsCopy } from './CopySettings.tsx';
import { QrCode } from './QrCode.tsx';
import { ShareDialog } from './ShareSwitches.tsx';
import { differing } from './shares.ts';
import { awayFrom, type DeviceRequest, type DeviceSend, type DevicesState } from './state.ts';
import { clockText, distrustText, pairingCode, type DeviceKind, type DeviceView, type DevicesView, type Shares } from '@harness/protocol/devices';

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

const thisKind = (kind: DeviceKind): string => (kind === 'phone' ? 'This phone' : 'This PC');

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

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section aria-label={title} className="devices-part">
      <h2 className="font-semibold">{title}</h2>
      {children}
    </section>
  );
}

function OnlineMark({ online, lastSeen, now }: { online: boolean; lastSeen: number | null; now: number }) {
  return (
    <span data-testid="device-online" title={online ? undefined : seenText(lastSeen, now)} className={`inline-flex flex-none items-center gap-1.5 ${online ? 'text-green' : 'text-faint'}`}>
      <span className={`size-[7px] rounded-full ${online ? 'bg-green shadow-[0_0_8px_var(--green)]' : 'border border-faint'}`} />
      {online ? 'Online' : 'Offline'}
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

type IconPopoverProps = { icon: string; color: string | null; kind: DeviceKind; seed: string; opener: RefObject<HTMLButtonElement | null>; onIcon(icon: string): void; onColor(color: string | null): void; onClose(): void };

function IconPopover(props: IconPopoverProps) {
  if (!usePhone()) return <IconFloat {...props} />;
  const { icon, color, kind, seed, onIcon, onColor, onClose } = props;
  return (
    <Sheet label="Icon and color" title="Icon and color" onClose={onClose}>
      <div className="sheet-content">
        <DeviceIconPicker icon={icon} color={color} seed={seed} kind={kind} onIcon={onIcon} onColor={onColor} />
      </div>
    </Sheet>
  );
}

function IconFloat({ icon, color, kind, seed, opener, onIcon, onColor, onClose }: IconPopoverProps) {
  const { box, ref } = useDismiss(onClose, { opener });
  useInside(box);
  const at = opener.current?.getBoundingClientRect();
  const zoom = opener.current === null ? 1 : zoomOf(opener.current);
  return (
    <div ref={ref} role="dialog" aria-label="Icon and color" style={{ top: ((at?.bottom ?? 0) + 6) / zoom, left: (at?.left ?? 0) / zoom }} className="fixed z-50 flex w-[340px] flex-col gap-2 overflow-y-auto rounded-[3px] border border-line2 bg-raised p-3 text-base shadow-[var(--shadow-float)]">
      <DeviceIconPicker icon={icon} color={color} seed={seed} kind={kind} onIcon={onIcon} onColor={onColor} />
    </div>
  );
}

export function NameField({ name, onName, className, label = 'Device name', onDone }: { name: string; onName(name: string): void; className: string; label?: string; onDone?(): void }) {
  const [text, setText] = useState(name);
  const [typing, setTyping] = useState(false);
  const canceled = useRef(false);
  const shown = typing ? text : name;
  const commit = (): void => {
    setTyping(false);
    const clean = text.trim();
    if (!canceled.current && clean !== '' && clean !== name) onName(clean);
    canceled.current = false;
    onDone?.();
  };
  return (
    <input
      aria-label={label}
      title="The name that your other Devices show"
      autoFocus={onDone !== undefined}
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
          canceled.current = true;
          event.currentTarget.blur();
        }
      }}
      data-keeps-esc
      className={className}
    />
  );
}

function OtherName({ name, onName }: { name: string; onName(name: string): void }) {
  const [open, setOpen] = useState(false);
  if (open) return <NameField name={name} label={`Name of ${name}`} onName={onName} onDone={() => setOpen(false)} className="device-name" />;
  return (
    <button type="button" title={`Rename ${name}`} onClick={() => setOpen(true)} className="device-name cursor-text truncate text-left">
      {name}
    </button>
  );
}

export function LinkState({ view }: { view: DevicesView['link'] }) {
  if (view.state === 'starting')
    return (
      <span role="status" className="flex items-center gap-2 text-muted">
        <Spinner /> {view.note ?? 'Starting the Device link…'}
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
      <span className="min-w-0 text-muted">
        <span className="text-green">On.</span> Your other Devices reach this PC at{' '}
        <span data-testid="device-origin" className="font-mono break-words text-text select-text">
          {view.origin ?? 'an unknown address'}
        </span>
      </span>
    );
  return <span className="text-muted">Off. Turn it on to use your Sessions on each of your PCs.</span>;
}

export function LocalOnly({ children }: { children: ReactNode }) {
  return (
    <p data-testid="local-only" className="text-sm text-muted">
      {children}
    </p>
  );
}

function PageHead({ children }: { children?: ReactNode }) {
  if (usePhone())
    return (
      <>
        <PhoneTitle title="Devices" />
        <PhoneActions>{children}</PhoneActions>
      </>
    );
  return (
    <header className="devices-head">
      <h1 className="text-xl">Devices</h1>
      {children}
    </header>
  );
}

function SmallDevices({ view }: { view: DevicesView }) {
  return (
    <div data-testid="devices-small" className="devices-page">
      <PageHead />
      <div className="devices-body">
        <div className="flex flex-col">
          {[{ ...view.self, online: true, lastSeen: null }, ...view.devices].map((device) => (
            <div key={device.deviceId} className="device-line">
              <DeviceIcon icon={device.icon} color={device.color} kind={device.kind} seed={device.deviceId} size={30} tile offline={!device.online} />
              <span className="flex min-w-0 flex-1 flex-col">
                <span className="truncate text-text">{device.name}</span>
                <span className="text-sm text-muted">{kindName(device.kind)}</span>
              </span>
              <OnlineMark online={device.online} lastSeen={device.lastSeen} now={Date.now()} />
            </div>
          ))}
        </div>
        <p className="max-w-[60ch] text-muted">This Device can only look here. To remove a Device or to change its icon from here, open the Devices page on {view.self.name}, click Sharing for this Device, and turn on Devices.</p>
      </div>
    </div>
  );
}

function ThisDevice({ view, ownColor, away, send, request }: { view: DevicesView; ownColor: string | null; away: string | null; send: DeviceSend; request: DeviceRequest }) {
  const self = view.self;
  const update = (change: { name?: string; icon?: string; color?: string | null }): void => void request((id) => ({ type: 'device-update', id, deviceId: 'self', ...change })).catch(() => {});
  return (
    <article aria-label={self.name} data-testid="this-device" className="device-card">
      <div className="flex items-center gap-3">
        {away === null ? (
          <IconPick icon={self.icon} color={self.color} picked={ownColor} kind={self.kind} seed={self.deviceId} size={44} title="Pick the icon and the color of this Device" onIcon={(icon) => update({ icon })} onColor={(color) => update({ color })} />
        ) : (
          <DeviceIcon icon={self.icon} color={self.color} kind={self.kind} seed={self.deviceId} size={44} tile />
        )}
        <div className="flex min-w-0 flex-1 flex-col">
          {away === null ? <NameField name={self.name} onName={(name) => update({ name })} className="device-name" /> : <span className="truncate text-md font-semibold text-text">{self.name}</span>}
          <span className="truncate text-sm text-muted" title={`Device ID ${self.deviceId}`}>
            {away === null ? thisKind(self.kind) : `${kindName(self.kind)}, open in this window`}
          </span>
        </div>
        <Switch label="Device link" checked={view.link.enabled} disabled={away !== null} onChange={(on) => send({ type: 'devices-enable', on })} className="flex-row-reverse">
          <span className="text-sm">Device link</span>
        </Switch>
      </div>
      <p className="text-sm">
        <LinkState view={view.link} />
      </p>
      {away !== null && <LocalOnly>Only {away} itself can turn it on or off, or change its name and its icon.</LocalOnly>}
    </article>
  );
}

type Fault = { title: string; text: string };

const problemTexts: Record<NonNullable<DevicesView['tailnet']['problem']>, Fault> = {
  'not-installed': { title: 'Tailscale is not installed on this PC.', text: 'Your Devices talk through Tailscale, a free app that makes a private network. Install it from tailscale.com on each Device, and sign in with the same account. Then turn on the Device link again.' },
  'not-running': { title: 'Tailscale does not run.', text: 'Start Tailscale and sign in. Then turn on the Device link again.' },
  'logged-out': { title: 'Tailscale is signed out.', text: 'Open Tailscale and sign in with the account of your other Devices. Then turn on the Device link again.' },
  'no-https': { title: 'HTTPS certificates are off in your Tailscale network.', text: 'Open the DNS page of the Tailscale admin console, and turn on HTTPS Certificates. The Device link uses them for its private address.' },
  error: { title: 'Tailscale gave an error.', text: 'Check that Tailscale runs and that you are signed in. Then refresh this page.' },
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
      small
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
        {device.name} loses all access to this PC at once: each remote window and each link of it ends. Your other PCs remove it too. To use it again, pair it again with a new pairing code. Then approve it on your other PCs.
      </p>
    </Dialog>
  );
}

const justLeft = (lastSeen: number | null): boolean => lastSeen !== null && Date.now() - lastSeen < 10 * second;

function lineOf(device: DeviceView, linkOn: boolean, by: string | undefined): string | null {
  if (device.state === 'pending') return device.addedBy === null ? null : `${by ?? 'Another Device of yours'} paired it. It has no access until you approve it here.`;
  if (linkOn && device.trustsThis && device.clock !== undefined) return clockText(device.name, device.clock);
  if (device.online || !linkOn || (device.trustsThis && justLeft(device.lastSeen))) return null;
  if (!device.trustsThis) return distrustText(device.name);
  return device.kind === 'phone' ? 'The Harness app on it is closed, or its Tailscale app is not connected.' : 'It is off, or a VPN program on it blocks Tailscale.';
}

function DeviceCard({ device, by, shares, now, linkOn, away, mine, opens, send, request, copy, onFiles }: { device: DeviceView; by?: string; shares: Shares; now: number; linkOn: boolean; away: string | null; mine: boolean; opens: boolean; send: DeviceSend; request: DeviceRequest; copy?: SettingsCopy; onFiles?(device: string): void }) {
  const [shown, setShown] = useState<'shares' | 'copy' | 'remove' | null>(null);
  const [menu, setMenu] = useState<{ x: number; y: number } | null>(null);
  const pending = device.state === 'pending';
  const update = (change: { name?: string; icon?: string; color?: string | null; shares?: Shares | null }): Promise<void> => request((id) => ({ type: 'device-update', id, deviceId: device.deviceId, ...change }));
  const changed = differing(device.custom).length;
  const facts = [mine ? thisKind(device.kind) : kindName(device.kind), device.kind === 'pc' && !pending ? `${device.sessions.toLocaleString('en-US')} ${device.sessions === 1 ? 'Session' : 'Sessions'}` : null, device.online || device.lastSeen === null ? null : seenText(device.lastSeen, now).replace('Seen', 'seen')].filter((fact) => fact !== null);
  const line = lineOf(device, linkOn, by);
  const close = (): void => setShown(null);
  const copies = !pending && device.kind === 'pc' && copy !== undefined && away === null;
  return (
    <article aria-label={device.name} data-testid="device-card" data-device={device.deviceId} data-pending={pending || undefined} className="device-card">
      <div className="flex items-center gap-3">
        <IconPick icon={device.icon} color={device.color} kind={device.kind} seed={device.deviceId} size={44} title={`Pick the icon and the color of ${device.name}`} onIcon={(icon) => void update({ icon }).catch(() => {})} onColor={(color) => void update({ color }).catch(() => {})} />
        <div className="flex min-w-0 flex-1 flex-col">
          {pending ? <span className="truncate text-md font-semibold text-text">{device.name}</span> : <OtherName name={device.name} onName={(name) => void update({ name }).catch(() => {})} />}
          <span className="truncate text-sm text-muted" title={[device.version === null ? null : `Harness ${device.version}`, `Paired ${dayOf(device.addedAt)}`, `Device ID ${device.deviceId}`].filter((fact) => fact !== null).join('\n')}>
            {facts.join(' · ')}
          </span>
        </div>
        <span className="flex-none text-sm">{pending ? <span className="text-acc2">Waits for you</span> : <OnlineMark online={device.online} lastSeen={device.lastSeen} now={now} />}</span>
      </div>
      {line !== null && away === null && <p className="text-sm text-muted">{line}</p>}
      <div className="device-actions">
        {pending && away !== null && <LocalOnly>Approve it on {away} itself.</LocalOnly>}
        {pending && away === null && (
          <BusyButton className="btn btn-primary h-7 px-3" busyText="Approving…" onClick={() => request((id) => ({ type: 'device-approve', id, deviceId: device.deviceId }))}>
            Approve
          </BusyButton>
        )}
        {!pending && device.kind === 'pc' && opens && (
          <button type="button" disabled={!device.online} title={device.online ? `Open the whole Harness of ${device.name} in a new Tab` : `${device.name} is offline`} onClick={() => send({ type: 'open-remote', device: device.deviceId, view: 'window' })} className="btn btn-secondary h-7 gap-1.5 px-3">
            <DevicesGlyph className="size-3.5" />
            Open
          </button>
        )}
        {!pending && away === null && device.kind === 'phone' && onFiles !== undefined && (
          <button type="button" title={`Open the storage of ${device.name}`} onClick={() => onFiles(device.deviceId)} className="btn btn-secondary h-7 gap-1.5 px-3">
            <Icon name="folder" className="size-3.5" />
            Files
          </button>
        )}
        {!pending && away === null && (
          <button type="button" aria-haspopup="dialog" title={`What ${device.name} can do on this PC`} onClick={() => setShown('shares')} className="btn btn-secondary h-7 px-3">
            {changed === 0 ? 'Sharing' : `Sharing, ${changed} changed`}
          </button>
        )}
        {copies ? (
          <button
            type="button"
            aria-label={`More for ${device.name}`}
            title="More"
            aria-haspopup="menu"
            aria-expanded={menu !== null}
            onClick={(event) => {
              const at = event.currentTarget.getBoundingClientRect();
              setMenu({ x: at.left, y: at.bottom + 4 });
            }}
            className="btn btn-plain ml-auto h-7 w-7 px-0"
          >
            <Icon name="dots" />
          </button>
        ) : (
          <button type="button" aria-haspopup="dialog" onClick={() => setShown('remove')} className="btn btn-plain ml-auto h-7 px-2 text-muted hover:text-red">
            Remove…
          </button>
        )}
      </div>
      {menu !== null && (
        <SessionMenu
          label={`More for ${device.name}`}
          title={device.name}
          groups={[[{ id: 'copy', label: 'Copy settings from it…', ...(device.online ? {} : { off: `${device.name} is offline` }), run: () => (setShown('copy'), null) }], [{ id: 'remove', label: 'Remove…', danger: true, run: () => (setShown('remove'), null) }]]}
          at={menu}
          onClose={() => setMenu(null)}
        />
      )}
      {shown === 'shares' && <ShareDialog device={device} global={shares} onChange={(next) => update({ shares: next })} onClose={close} />}
      {shown === 'copy' && copy !== undefined && <CopySettingsDialog device={device} copy={copy} onClose={close} />}
      {shown === 'remove' && <RemoveDialog device={device} onRemove={() => request((id) => ({ type: 'device-remove', id, deviceId: device.deviceId }))} onClose={close} />}
    </article>
  );
}

function Offer({ view, send, request, now }: { view: DevicesView; send: DeviceSend; request: DeviceRequest; now: number }) {
  const offer = view.offer;
  const linkOn = view.link.state === 'on';
  if (offer === null)
    return (
      <>
        <ol className="device-steps">
          <li>Install Tailscale on both Devices, and sign in with the same account.</li>
          <li>Make a code here. It holds for 10 minutes and for one Device.</li>
          <li>On another PC, open its Devices page and type the code next to {view.self.name}. With a phone, scan the picture that shows here.</li>
        </ol>
        <div className="flex flex-wrap items-center gap-2">
          <BusyButton className="btn btn-secondary h-7 gap-2" disabled={!linkOn} busyText="Making a code…" onClick={() => request((id) => ({ type: 'device-pair-offer', id, kind: 'pc' }))}>
            Code for a PC
          </BusyButton>
          <BusyButton className="btn btn-secondary h-7 gap-2" disabled={!linkOn} busyText="Making a code…" onClick={() => request((id) => ({ type: 'device-pair-offer', id, kind: 'phone' }))}>
            Code for a phone
          </BusyButton>
          {!linkOn && view.link.state !== 'starting' && <span className="text-sm text-faint">Turn on the Device link first.</span>}
        </div>
      </>
    );
  const left = Math.max(0, offer.expires - now);
  if (left === 0)
    return (
      <div data-testid="pairing-offer" className="flex flex-col items-start gap-3">
        <p className="text-muted">The pairing code has expired.</p>
        <div className="flex flex-wrap gap-2">
          <BusyButton className="btn btn-secondary h-7" disabled={!linkOn} busyText="Making a code…" onClick={() => request((id) => ({ type: 'device-pair-offer', id, kind: offer.kind }))}>
            Make a new code
          </BusyButton>
          <button type="button" className="btn btn-plain h-7" onClick={() => send({ type: 'device-pair-cancel' })}>
            Close
          </button>
        </div>
      </div>
    );
  const time = `${Math.floor(left / minute)}:${String(Math.floor((left % minute) / second)).padStart(2, '0')}`;
  return (
    <div data-testid="pairing-offer" className="flex flex-wrap items-start gap-5">
      {offer.kind === 'phone' && offer.phoneUrl !== null && <QrCode text={offer.phoneUrl} size={176} label="QR code for the phone" />}
      <div className="flex min-w-0 flex-[1_1_16rem] flex-col items-start gap-2.5">
        <span data-testid="pairing-code" className="font-mono text-2xl leading-none font-semibold tracking-[0.08em] whitespace-nowrap text-text select-text">
          {offer.code}
        </span>
        <span className="text-sm text-muted">
          The code holds for <span className="text-text tabular-nums">{time}</span> and for one {kindName(offer.kind)}.
        </span>
        {offer.kind === 'phone' ? (
          <p className="text-sm text-muted">
            Scan the picture with the camera of the phone. The page that opens installs the app and pairs it. Or open this address on the phone: <span className="font-mono break-words text-text select-text">{offer.phoneUrl}</span>
          </p>
        ) : (
          <p className="text-sm text-muted">
            On the other PC, open Devices, find {view.self.name} under “Join another PC”, and type the code.
          </p>
        )}
        <button type="button" className="btn btn-secondary h-7 px-3" onClick={() => send({ type: 'device-pair-cancel' })}>
          Cancel the code
        </button>
      </div>
    </div>
  );
}

function JoinForm({ origin, request }: { origin: string | null; request: DeviceRequest }) {
  const [address, setAddress] = useState('');
  const [code, setCode] = useState('');
  const [done, setDone] = useState(false);
  const target = origin ?? address.trim();
  const plain = pairingCode(code);
  const ready = target !== '' && plain !== null;
  if (done) return <span className="text-sm text-green">Paired.</span>;
  return (
    <form className="device-join" onSubmit={(event) => event.preventDefault()}>
      {origin === null && <input aria-label="Address of the other PC" placeholder="https://desk-pc.demo-net.ts.net:47811" spellCheck={false} value={address} onChange={(event) => setAddress(event.target.value)} className="chip min-w-0 flex-[1_1_100%] font-mono" />}
      <input aria-label="Pairing code" placeholder="Code of that PC" spellCheck={false} maxLength={14} value={code} onChange={(event) => setCode(event.target.value.toUpperCase())} className="chip w-[150px] min-w-0 font-mono" />
      <BusyButton type="submit" className="btn btn-secondary h-7 px-3" disabled={!ready} title={ready ? undefined : 'Type the code that the other PC shows'} busyText="Joining…" onClick={() => request((id) => ({ type: 'device-pair-join', id, origin: target, code: plain ?? '' })).then(() => setDone(true))}>
        Join
      </BusyButton>
    </form>
  );
}

const osName = (os: string): string => (os === '' ? 'Device' : /^ios$/i.test(os) ? 'iOS' : /^macos$/i.test(os) ? 'macOS' : `${os.slice(0, 1).toUpperCase()}${os.slice(1)}`);

const osIcon = (os: string): string => (/android|ios/i.test(os) ? 'phone' : /mac/i.test(os) ? 'laptop' : 'desktop');

type Peer = DevicesView['tailnet']['peers'][number];

function Tailnet({ view, request, now }: { view: DevicesView; request: DeviceRequest; now: number }) {
  if (view.link.state !== 'on') return <p className="text-muted">Your other PCs show here while the Device link is on.</p>;
  const paired = new Set(view.devices.filter((device) => device.state !== 'removed').map((device) => device.deviceId));
  const others = view.tailnet.peers.filter((peer) => peer.deviceId === null || !paired.has(peer.deviceId)).sort((a, b) => Number(b.online) - Number(a.online));
  const ready = others.filter((peer) => peer.harness && peer.origin !== null);
  const rest = others.filter((peer) => !ready.includes(peer));
  const row = (peer: Peer, form: ReactNode): ReactNode => (
    <div key={peer.name} data-testid="tailnet-peer" className="device-line">
      <DeviceIcon icon={osIcon(peer.os)} color={null} offline={!peer.online} size={18} />
      <span className="flex min-w-0 flex-1 flex-col">
        <span className="truncate text-text">{peer.name}</span>
        <span className="flex gap-2 text-sm text-faint">
          <span>{osName(peer.os)}</span>
          <OnlineMark online={peer.online} lastSeen={peer.lastSeen} now={now} />
        </span>
      </span>
      {form}
    </div>
  );
  return (
    <>
      <p className="text-muted">{view.tailnet.running ? 'Make a code on the other PC. Then type it here, next to the name of that PC.' : 'Start Tailscale to see your other PCs here.'}</p>
      {ready.length > 0 && <div className="flex flex-col">{ready.map((peer) => row(peer, <JoinForm origin={peer.origin} request={request} />))}</div>}
      {view.tailnet.running && ready.length === 0 && <p className="text-sm text-faint">No other PC with a Harness is in your Tailscale network now. Start the Harness there, and turn on its Device link.</p>}
      {rest.length > 0 && (
        <details className="setting-more">
          <summary>
            <Icon name="right" className="size-3" />
            {rest.length} more in your Tailscale network, with no Harness
          </summary>
          {rest.map((peer) => row(peer, null))}
        </details>
      )}
      <details className="setting-more">
        <summary>
          <Icon name="right" className="size-3" />
          Join by address
        </summary>
        <div className="pt-1.5">
          <JoinForm origin={null} request={request} />
        </div>
      </details>
    </>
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
      <div className="devices-page">
        <PageHead />
        <div className="devices-body">
          <Wait text="Reading the Devices…" />
        </div>
      </div>
    );
  if (view.small === true) return <SmallDevices view={view} />;
  const shown = view.devices.filter((device) => device.state !== 'removed').sort((a, b) => Number(b.state === 'pending') - Number(a.state === 'pending') || Number(b.online) - Number(a.online) || compareTextLoose(a.name, b.name));
  const linkOn = view.link.state === 'on';
  const away = awayFrom(state);
  return (
    <div data-testid="devices-page" className="devices-page">
      <PageHead>
        <button type="button" aria-label="Device settings" title="Open the Devices section of the Settings" className="btn btn-plain h-7 w-7 px-0" onClick={onSettings}>
          <Icon name="gear" />
        </button>
        <button type="button" aria-label="Refresh" title="Read the state of each Device again" className="btn btn-plain h-7 w-7 px-0" onClick={() => send({ type: 'devices-refresh' })}>
          <Icon name="sync" />
        </button>
      </PageHead>
      <div className="devices-body">
        <p className="text-sm text-muted">Your PCs and your phone as one private network. Each Device gives the others only what you share.</p>
        <Faults faults={faultsOf(view)} />
        <div className="device-grid">
          <ThisDevice view={view} ownColor={ownColor} away={away} send={send} request={request} />
          {shown.map((device) => (
            <DeviceCard key={device.deviceId} device={device} by={view.devices.find((item) => item.deviceId === device.addedBy)?.name} shares={shares} now={slow} linkOn={linkOn} away={away} mine={state.remote?.viewer === device.deviceId} opens={state.remote === null || (state.remote.via === null && state.remote.viewer !== device.deviceId)} send={send} request={request} copy={copy} onFiles={onFiles} />
          ))}
        </div>
        {away === null ? (
          <div className="devices-add">
            <Section title="Add a Device">
              <Offer view={view} send={send} request={request} now={now} />
            </Section>
            <Section title="Join another PC">
              <Tailnet view={view} request={request} now={slow} />
            </Section>
          </div>
        ) : (
          <Section title="Add a Device">
            <LocalOnly>Open the Devices page on {away} itself. It makes the pairing codes.</LocalOnly>
          </Section>
        )}
      </div>
    </div>
  );
}
