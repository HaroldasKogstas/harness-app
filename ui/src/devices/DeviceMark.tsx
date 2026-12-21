import { createContext, use, useMemo, type ReactNode } from 'react';
import type { PeerDevice } from '@harness/extension-api';
import type { DevicesView } from '@harness/protocol/devices';
import { DeviceIcon } from './icons.tsx';

const Devices = createContext<DevicesView | null>(null);

const RemoteWindow = createContext(false);

export function DevicesProvider({ view, remote = false, children }: { view: DevicesView | null; remote?: boolean; children: ReactNode }) {
  return (
    <RemoteWindow value={remote}>
      <Devices value={view}>{children}</Devices>
    </RemoteWindow>
  );
}

export const entryDevice = (entry: object | null): string | null => (entry !== null && 'device' in entry && typeof entry.device === 'string' ? entry.device : null);

export function DeviceMark({ device }: { device: string }) {
  const view = use(Devices);
  const found = view?.devices.find((item) => item.deviceId === device);
  if (view?.self.deviceId === device) return null;
  return (
    <span data-testid="device-mark" className="inline-flex items-center gap-1.5 font-mono text-[11px] text-muted">
      <DeviceIcon icon={found?.icon} color={found?.color} kind={found?.kind} seed={device} size={12} />
      from {found?.name ?? 'another Device'}
    </span>
  );
}

export function usePeerPcs(): readonly PeerDevice[] {
  const view = use(Devices);
  const remote = use(RemoteWindow);
  return useMemo(
    () => (remote || view === null || view.link.state !== 'on' ? [] : view.devices.filter((device) => device.state === 'trusted' && device.kind === 'pc').map((device) => ({ deviceId: device.deviceId, name: device.name, online: device.online }))),
    [view, remote],
  );
}

export function DeviceBadge({ device, className = '' }: { device: string; className?: string }) {
  const view = use(Devices);
  const found = view?.devices.find((item) => item.deviceId === device);
  const name = found?.name ?? 'another Device';
  return (
    <span data-testid="device-badge" title={`On ${name}`} className={`inline-flex flex-none ${className}`}>
      <DeviceIcon icon={found?.icon} color={found?.color} kind={found?.kind} seed={device} size={12} label={`On ${name}`} />
    </span>
  );
}
