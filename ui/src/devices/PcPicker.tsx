import { useCallback, useRef, useState, type RefObject } from 'react';
import { togglePc, type Pc, type PcChoice, type PcPickProps } from '@harness/extension-api';
import { usePhone } from '../compact/mode.ts';
import { Sheet, SheetRow } from '../compact/Sheet.tsx';
import { Mark, useFitRight } from '../controls.tsx';
import { useOpenToRoom } from '../float.ts';
import { Icon } from '../icons.tsx';
import { menuKeys, useDismiss } from '../SessionMenu.tsx';
import { useSyncedState } from '../synced.ts';
import { DeviceBadge, usePcPick, usePcs } from './DeviceMark.tsx';

const lastText = 'At least one Device stays on';

const PcIcon = ({ pc }: { pc: Pc }) => <DeviceBadge device={pc.deviceId} color={pc.color} off={!pc.online} />;

const PcIcons = ({ pcs }: { pcs: readonly Pc[] }) => (
  <span className="flex flex-none gap-1">
    {pcs.map((pc) => (
      <PcIcon key={pc.deviceId} pc={pc} />
    ))}
  </span>
);

function usePicks({ value: saved, onChange }: PcPickProps) {
  const [value, pick] = useSyncedState<readonly string[] | null>(saved ?? null, (next) => onChange(next === null ? undefined : [...next]));
  const pcs = usePcs();
  const { pcs: picked, all } = usePcPick(value ?? undefined);
  const change = (next: string[] | null): void => {
    if (JSON.stringify(next) !== JSON.stringify(value)) pick(next);
  };
  return { pcs, picked, all, every: () => change(null), only: (pc: Pc) => change([pc.deviceId]), toggle: (pc: Pc) => change(togglePc(pcs, value ?? undefined, pc.deviceId) ?? null) };
}

function PcSheetRows(props: PcPickProps) {
  const { pcs, picked, all, every, only, toggle } = usePicks(props);
  return (
    <>
      <SheetRow label="All Devices" checked={all} role="menuitemcheckbox" stay onSelect={every} />
      {pcs.map((pc) => (
        <div key={pc.deviceId} className="sheet-pair">
          <SheetRow icon={<PcIcon pc={pc} />} label={pc.name} {...(pc.online ? {} : { detail: 'Offline' })} checked={picked.includes(pc)} role="menuitemcheckbox" stay onSelect={() => toggle(pc)} />
          <button type="button" aria-label={`Only ${pc.name}`} onClick={() => only(pc)} className="sheet-only">
            Only
          </button>
        </div>
      ))}
    </>
  );
}

const rowClass = 'group flex h-7 flex-none items-center rounded-[3px] pr-2 hover:bg-hover has-[:focus-visible]:bg-hover';

const checkClass = 'flex h-full min-w-0 flex-1 items-center gap-2 pl-2 text-left outline-none';

function PcMenuRows(props: PcPickProps) {
  const { pcs, picked, all, every, only, toggle } = usePicks(props);
  return (
    <>
      <div className={rowClass}>
        <button type="button" role="menuitemcheckbox" aria-checked={all} onClick={every} className={checkClass}>
          <Mark kind="check" on={all} />
          All Devices
        </button>
      </div>
      <div role="separator" className="my-1 h-px flex-none bg-line" />
      {pcs.map((pc) => {
        const on = picked.includes(pc);
        const alone = on && picked.length === 1;
        return (
          <div key={pc.deviceId} data-pc={pc.deviceId} className={rowClass}>
            <button type="button" role="menuitemcheckbox" aria-checked={on} title={alone ? lastText : pc.name} onClick={() => toggle(pc)} className={checkClass}>
              <Mark kind="check" on={on} />
              <PcIcon pc={pc} />
              <span className="min-w-0 flex-1 truncate">{pc.name}</span>
            </button>
            <span className="grid w-14 flex-none justify-items-end [&>*]:[grid-area:1/1]">
              <span className={`text-sm text-faint ${alone ? '' : 'group-hover:invisible group-has-[:focus-visible]:invisible'}`}>{pc.here ? 'this PC' : pc.online ? '' : 'offline'}</span>
              {!alone && (
                <button
                  type="button"
                  title={`Show only ${pc.name}`}
                  aria-label={`Only ${pc.name}`}
                  onClick={(event) => {
                    event.currentTarget.closest('[data-pc]')?.querySelector<HTMLElement>('[role]')?.focus();
                    only(pc);
                  }}
                  className="text-sm text-acc2 opacity-0 group-hover:opacity-100 group-has-[:focus-visible]:opacity-100 hover:underline"
                >
                  Only
                </button>
              )}
            </span>
          </div>
        );
      })}
    </>
  );
}

export function PcChoiceRows({ choice }: { choice: PcChoice }) {
  const props = { value: choice.useValue(), onChange: choice.onChange };
  return usePhone() ? <PcSheetRows {...props} /> : <PcMenuRows {...props} />;
}

export function PcChoiceIcons({ choice }: { choice: PcChoice }) {
  const { pcs, all } = usePcPick(choice.useValue());
  return all ? null : <PcIcons pcs={pcs} />;
}

function PcMenu({ opener, onClose, ...props }: PcPickProps & { opener: RefObject<HTMLElement | null>; onClose(): void }) {
  const { box, ref } = useDismiss(onClose, { opener, keys: menuKeys });
  useOpenToRoom(box, 'down');
  useFitRight(box);
  return (
    <div ref={ref} role="menu" aria-label="Devices" className="absolute top-full left-0 z-50 mt-1 flex w-60 flex-col overflow-y-auto rounded-[3px] border border-line2 bg-raised p-1 text-base shadow-[var(--shadow-float)]">
      <PcMenuRows {...props} />
    </div>
  );
}

export function PcFilter(props: PcPickProps) {
  const phone = usePhone();
  const pcs = usePcs();
  const { pcs: picked, all } = usePcPick(props.value);
  const [open, setOpen] = useState(false);
  const opener = useRef<HTMLButtonElement>(null);
  const close = useCallback(() => setOpen(false), []);
  if (pcs.length < 2) return null;
  const one = picked.length === 1 ? picked[0] : undefined;
  const text = all ? 'All Devices' : one === undefined ? `${picked.length} Devices` : one.name;
  return (
    <span className="select-box">
      <button ref={opener} type="button" aria-haspopup={phone ? 'dialog' : 'menu'} aria-expanded={open} aria-label={`Devices: ${text}`} title={all ? undefined : picked.map((pc) => pc.name).join(', ')} onClick={() => setOpen((value) => !value)} className="select">
        {!all && <PcIcons pcs={picked} />}
        <span className="max-w-[160px] min-w-0 truncate">{text}</span>
        <Icon name="down" className="size-3 flex-none text-faint" />
      </button>
      {open && phone && (
        <Sheet label="Devices" title="Devices" onClose={close}>
          <div role="menu" aria-label="Devices" className="sheet-part">
            <PcSheetRows {...props} />
          </div>
        </Sheet>
      )}
      {open && !phone && <PcMenu {...props} opener={opener} onClose={close} />}
    </span>
  );
}
