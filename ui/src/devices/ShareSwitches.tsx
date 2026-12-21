import { useState } from 'react';
import { Switch } from '../controls.tsx';
import { changedShares, deviceShare, differing, globalShare, kindDefault, shareTexts } from './shares.ts';
import { shareClasses, type DeviceKind, type Shares } from '@harness/protocol/devices';

export function ShareSwitches({ global, own, kind, name, onChange }: { global: Shares; own: Shares | null; kind: DeviceKind; name: string; onChange(shares: Shares | null): void | Promise<void> }) {
  const changed = differing(own);
  const [failed, setFailed] = useState<string | null>(null);
  const change = (next: Shares | null): void => {
    setFailed(null);
    void Promise.resolve(onChange(next)).catch((error: unknown) => setFailed(error instanceof Error ? error.message : String(error)));
  };
  return (
    <div data-testid="share-switches" className="flex flex-col">
      {shareClasses.map((share) => {
        const on = deviceShare(global, own, kind, share);
        const differs = own?.[share] !== undefined;
        const base = globalShare(global, share) && kindDefault(share, kind);
        return (
          <div key={share} className="flex items-center gap-3 py-1">
            <Switch label={`${shareTexts[share].name} for ${name}`} checked={on} onChange={(next) => change(changedShares(global, own, kind, share, next))} />
            <span className="flex min-w-0 flex-1 flex-col">
              <span className={`flex items-center gap-2 ${on ? 'text-text' : 'text-muted'}`}>
                {shareTexts[share].name}
                {differs && (
                  <span className="font-mono text-[10px] text-acc2" title={`The default is ${base ? 'on' : 'off'}`}>
                    changed
                  </span>
                )}
              </span>
              <span className="text-[11.5px] leading-snug text-faint">
                {shareTexts[share].line}
              </span>
            </span>
          </div>
        );
      })}
      {failed !== null && (
        <span role="alert" className="pt-1 text-[12px] text-red">
          {failed}
        </span>
      )}
      {changed.length > 0 && (
        <div className="pt-1.5">
          <button type="button" className="btn btn-plain h-7 border-line px-2.5 text-[12px]" onClick={() => change(null)}>
            Use the defaults
          </button>
        </div>
      )}
    </div>
  );
}
