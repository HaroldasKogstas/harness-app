import { useState } from 'react';
import { Switch } from '../controls.tsx';
import { Dialog } from '../Dialog.tsx';
import { SettingRow, SettingsFilter } from '../SettingRow.tsx';
import { changedShares, deviceShare, differing, globalShare, kindDefault, shareTexts } from './shares.ts';
import { shareClasses, type DeviceView, type Shares } from '@harness/protocol/devices';

export function ShareDialog({ device, global, onChange, onClose }: { device: DeviceView; global: Shares; onChange(shares: Shares | null): Promise<void>; onClose(): void }) {
  const { name, kind, custom: own } = device;
  const [failed, setFailed] = useState<string | null>(null);
  const change = (next: Shares | null): void => {
    setFailed(null);
    onChange(next).catch((error: unknown) => setFailed(error instanceof Error ? error.message : String(error)));
  };
  return (
    <Dialog
      title={`Sharing with ${name}`}
      onClose={onClose}
      footer={
        <>
          <button type="button" disabled={differing(own).length === 0} className="btn btn-plain border-line" onClick={() => change(null)}>
            Use the defaults
          </button>
          <span className="flex-1" />
          <button type="button" className="btn btn-secondary" onClick={onClose}>
            Close
          </button>
        </>
      }
    >
      <p className="text-muted">What {name} can do on this PC. A change here counts only for {name}. The defaults for all Devices are in Settings, under Devices.</p>
      {failed !== null && (
        <p role="alert" className="text-red">
          {failed}
        </p>
      )}
      <SettingsFilter value="">
        <div data-testid="share-switches" className="settings-part">
          {shareClasses.map((share) => {
            const on = deviceShare(global, own, kind, share);
            return (
              <SettingRow key={share} name={shareTexts[share].name} changed={own?.[share] !== undefined} onReset={() => change(changedShares(global, own, kind, share, globalShare(global, share) && kindDefault(share, kind)))} note={shareTexts[share].line}>
                <Switch label={`${shareTexts[share].name} for ${name}`} checked={on} onChange={(next) => change(changedShares(global, own, kind, share, next))} />
              </SettingRow>
            );
          })}
        </div>
      </SettingsFilter>
    </Dialog>
  );
}
