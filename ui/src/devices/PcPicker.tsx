import { useCallback, useRef, useState, type ReactNode, type RefObject } from 'react';
import { pcsValue, sessionValue, togglePc, type Pc, type PcBase, type PcChoice, type PcPickProps } from '@harness/extension-api';
import { usePhone } from '../compact/mode.ts';
import { Sheet, SheetRow } from '../compact/Sheet.tsx';
import { Mark, useFitRight } from '../controls.tsx';
import { useOpenToRoom } from '../float.ts';
import { Icon } from '../icons.tsx';
import { menuKeys, useDismiss } from '../SessionMenu.tsx';
import { useSyncedState } from '../synced.ts';
import { DeviceBadge, useListedPcs, usePanelPcs, usePcPick } from './DeviceMark.tsx';

const lastText = 'At least one Device stays on';

const sessionText = 'PC of the Session';

const sessionNote = 'The numbers follow the Session in the active Tab';

export type WholePanel = { name: string; choices: readonly PcChoice[] };

type PickerProps = PcPickProps & { base?: PcBase | undefined; mixed?: boolean; whole?: WholePanel | undefined };

const signOf = (value: readonly string[] | undefined): string => JSON.stringify(value ?? null);

export const sameChoice = (choices: readonly PcChoice[]): boolean => new Set(choices.map((choice) => signOf(choice.value()))).size < 2;

const PcIcon = ({ pc }: { pc: Pc }) => <DeviceBadge device={pc.deviceId} color={pc.color} off={!pc.online} />;

const PcIcons = ({ pcs }: { pcs: readonly Pc[] }) => (
  <span className="flex flex-none gap-1">
    {pcs.map((pc) => (
      <PcIcon key={pc.deviceId} pc={pc} />
    ))}
  </span>
);

const mixedValue: readonly string[] = [];

function usePicks({ value: saved, onChange, base, mixed: unlike = false, whole }: PickerProps) {
  const [value, pick] = useSyncedState<readonly string[] | null>(unlike ? mixedValue : saved === undefined || saved.length === 0 ? null : saved, (next) => onChange(next === null ? undefined : [...next]));
  const now = value ?? undefined;
  const mixed = value?.length === 0;
  const [spread, setSpread] = useState<string | null>(null);
  const panel = usePanelPcs();
  const pcs = useListedPcs();
  const own = panel?.own ?? pcs.find((pc) => pc.here)?.deviceId ?? '';
  const { pcs: found, all, session } = usePcPick(now, base);
  const picked = mixed || session ? [] : found;
  const change = (next: string[] | undefined): void => {
    if (signOf(next) !== signOf(now)) pick(next ?? null);
  };
  const same = whole !== undefined && (spread === signOf(now) || sameChoice(whole.choices));
  return {
    pcs,
    own,
    picked,
    all: all && !mixed,
    session: panel === null ? null : { on: session && !mixed, name: pcs.length > 1 ? (pcs.find((pc) => pc.deviceId === panel.session)?.name ?? '') : '', pick: () => change(sessionValue(base)) },
    every: () => change(pcsValue(pcs, pcs, base)),
    only: (pc: Pc) => change(pcsValue(pcs, [pc], base)),
    toggle: (pc: Pc) => change(mixed ? pcsValue(pcs, [pc], base) : togglePc(pcs, now, pc.deviceId, base)),
    whole:
      whole === undefined || whole.choices.length < 2
        ? null
        : {
            name: `Use for the whole ${whole.name}`,
            off: same ? `Each Module of the ${whole.name} has this choice` : undefined,
            run: () => {
              for (const choice of whole.choices) choice.onChange(now === undefined ? undefined : [...now]);
              setSpread(signOf(now));
            },
          },
  };
}

type Picks = ReturnType<typeof usePicks>;

function PcSheetRows(props: PickerProps) {
  const { pcs, picked, all, session, every, only, toggle, whole } = usePicks(props);
  return (
    <>
      <SheetRow label="All Devices" checked={all} role="menuitemcheckbox" stay onSelect={every} />
      {session !== null && <SheetRow label={sessionText} {...(session.name === '' ? {} : { detail: `Now ${session.name}` })} checked={session.on} role="menuitemcheckbox" stay onSelect={session.pick} />}
      {pcs.map((pc) => (
        <div key={pc.deviceId} className="sheet-pair">
          <SheetRow icon={<PcIcon pc={pc} />} label={pc.name} {...(pc.online ? {} : { detail: 'Offline' })} checked={picked.includes(pc)} role="menuitemcheckbox" stay onSelect={() => toggle(pc)} />
          <button type="button" aria-label={`Only ${pc.name}`} onClick={() => only(pc)} className="sheet-only">
            Only
          </button>
        </div>
      ))}
      {whole !== null && <SheetRow label={whole.name} {...(whole.off === undefined ? {} : { off: whole.off })} stay onSelect={whole.run} />}
    </>
  );
}

const rowClass = 'group flex h-7 flex-none items-center rounded-[3px] pr-2 hover:bg-hover has-[:focus-visible]:bg-hover';

const checkClass = 'flex h-full min-w-0 flex-1 items-center gap-2 pl-2 text-left outline-none';

const Line = () => <div role="separator" className="my-1 h-px flex-none bg-line" />;

function ModeRow({ on, title, note = '', onPick, children }: { on: boolean; title?: string; note?: string; onPick(): void; children: ReactNode }) {
  return (
    <div className={rowClass}>
      <button type="button" role="menuitemcheckbox" aria-checked={on} title={title} onClick={onPick} className={checkClass}>
        <Mark kind="check" on={on} />
        <span className="flex-none">{children}</span>
        <span className="min-w-0 flex-1 truncate text-right text-sm text-faint">{note}</span>
      </button>
    </div>
  );
}

function WholeRow({ whole }: { whole: NonNullable<Picks['whole']> }) {
  return (
    <>
      <Line />
      <div className={rowClass}>
        <button type="button" role="menuitem" aria-disabled={whole.off !== undefined} title={whole.off} onClick={() => whole.off === undefined && whole.run()} className={`${checkClass} ${whole.off === undefined ? '' : 'text-faint'}`}>
          <span aria-hidden="true" className="w-4 flex-none" />
          {whole.name}
        </button>
      </div>
    </>
  );
}

function PcMenuRows(props: PickerProps) {
  const { pcs, own, picked, all, session, every, only, toggle, whole } = usePicks(props);
  return (
    <>
      <ModeRow on={all} onPick={every}>
        All Devices
      </ModeRow>
      {session !== null && (
        <ModeRow on={session.on} title={sessionNote} note={session.name} onPick={session.pick}>
          {sessionText}
        </ModeRow>
      )}
      <Line />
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
              <span className={`text-sm text-faint ${alone ? '' : 'group-hover:invisible group-has-[:focus-visible]:invisible'}`}>{pc.deviceId === own ? 'this PC' : pc.online ? '' : 'offline'}</span>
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
      {whole !== null && <WholeRow whole={whole} />}
    </>
  );
}

export function PcChoiceRows({ choice, whole }: { choice: PcChoice; whole?: WholePanel }) {
  const props = { value: choice.useValue(), onChange: choice.onChange, base: choice.base, whole };
  return usePhone() ? <PcSheetRows {...props} /> : <PcMenuRows {...props} />;
}

export function PcChoiceIcons({ choice }: { choice: PcChoice }) {
  const { pcs, all } = usePcPick(choice.useValue(), choice.base);
  return all ? null : <PcIcons pcs={pcs} />;
}

function PcMenu({ opener, onClose, ...props }: PickerProps & { opener: RefObject<HTMLElement | null>; onClose(): void }) {
  const { box, ref } = useDismiss(onClose, { opener, keys: menuKeys });
  useOpenToRoom(box, 'down');
  useFitRight(box);
  return (
    <div ref={ref} role="menu" aria-label="Devices" className="absolute top-full left-0 z-50 mt-1 flex w-60 flex-col overflow-y-auto rounded-[3px] border border-line2 bg-raised p-1 text-base shadow-[var(--shadow-float)]">
      <PcMenuRows {...props} />
    </div>
  );
}

export const mixedText = 'Set in each Module';

export function PcFilter({ label = 'Devices', ...props }: PickerProps & { label?: string }) {
  const phone = usePhone();
  const pcs = useListedPcs();
  const { pcs: picked, all, session } = usePcPick(props.value, props.base);
  const [open, setOpen] = useState(false);
  const opener = useRef<HTMLButtonElement>(null);
  const close = useCallback(() => setOpen(false), []);
  if (pcs.length < 2) return null;
  const one = picked.length === 1 ? picked[0] : undefined;
  const mode = props.mixed === true ? mixedText : session ? sessionText : all ? 'All Devices' : null;
  const text = mode ?? (one === undefined ? `${picked.length} Devices` : one.name);
  return (
    <span className="select-box">
      <button ref={opener} type="button" aria-haspopup={phone ? 'dialog' : 'menu'} aria-expanded={open} aria-label={`${label}: ${text}`} title={mode === null ? picked.map((pc) => pc.name).join(', ') : undefined} onClick={() => setOpen((value) => !value)} className="select">
        {mode === null && <PcIcons pcs={picked} />}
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
