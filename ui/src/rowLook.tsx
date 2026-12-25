import { createContext, use, type MouseEvent, type ReactNode } from 'react';
import { SheetContext, SheetRow } from './compact/Sheet.tsx';
import { Mark } from './controls.tsx';
import { Icon, type IconName } from './icons.tsx';

export type OptionPage = 'mode' | 'model' | 'effort' | 'compact' | 'remote';

export type RowLook = { kind: 'chip' | 'size' | 'mark' } | { kind: 'row'; page: OptionPage | null; go(page: OptionPage | null): void };

const chipLook: RowLook = { kind: 'chip' };

export const RowLookContext = createContext<RowLook>(chipLook);

export const useRowLook = (): RowLook => use(RowLookContext);

export const toggleClass = 'row-toggle hover-lift flex flex-none items-center rounded-[2px] border px-1.5';

export const wordClass = 'row-word-chip hover-lift flex flex-none items-center rounded-[2px] border font-mono text-xs whitespace-nowrap text-muted';

export const SizeText = ({ text, className = '' }: { text: string; className?: string }) => <span data-size-text={text} className={`flex-none ${className}`} />;

export const ToggleSize = ({ icon, children }: { icon: IconName; children?: ReactNode }) => (
  <span className={`${toggleClass} border-line2`}>
    <Icon name={icon} className="size-3.5 flex-none" />
    {children}
  </span>
);

export const OptionMark = ({ icon, className = 'text-acc2' }: { icon: IconName; className?: string }) => <Icon name={icon} className={`size-3 flex-none ${className}`} />;

export const rowTint = (on: boolean): string => `outline-none ${on ? 'bg-tint text-text focus:shadow-[inset_2px_0_0_var(--acc)]' : 'text-muted hover:bg-hover focus:bg-hover focus:text-text focus:shadow-[inset_2px_0_0_var(--acc)]'}`;

export function PickRow({ label, detail = '', value = '', on = false, name, title, mono = false, inner = false, line = false, stay = false, opened, onSelect }: { label: string; detail?: string; value?: string; on?: boolean; name?: string; title?: string; mono?: boolean; inner?: boolean; line?: boolean; stay?: boolean; opened?: boolean; onSelect(): void }) {
  const mark = opened === undefined ? '' : opened ? ' ▾' : ' ▸';
  const end = opened === undefined ? value : <Icon name="down" className={`size-4 ${opened ? '' : '-rotate-90'}`} />;
  if (use(SheetContext) !== null)
    return (
      <>
        {line && <div role="separator" className="sheet-line" />}
        <SheetRow role="option" checked={on} label={inner ? <span className="pl-4">{label}</span> : label} detail={detail === '' ? undefined : detail} value={end === '' ? undefined : opened === undefined || value === '' ? end : <span className="flex items-center gap-2">{value}{end}</span>} stay={stay || opened !== undefined} onSelect={onSelect} />
      </>
    );
  return (
    <div
      role="option"
      tabIndex={-1}
      aria-label={name}
      aria-selected={on}
      aria-expanded={opened}
      title={title}
      onMouseDown={(event) => event.preventDefault()}
      onClick={onSelect}
      className={`cursor-pointer px-3 py-1 ${mono ? 'font-mono text-sm' : 'text-base'} ${rowTint(on)} ${inner ? 'pl-6' : ''} ${line ? 'border-t border-line' : ''} ${opened === undefined ? '' : 'flex items-center justify-between'}`}
    >
      {label}
      {value + mark !== '' && (
        <span aria-hidden={mark !== '' || undefined} className={`text-faint ${mark === '' ? 'ml-1.5' : ''}`}>
          {(value + mark).trim()}
        </span>
      )}
      {detail !== '' && <div className="font-sans text-xs text-faint">{detail}</div>}
    </div>
  );
}

export function OptionRow({ icon, tone = 'text-faint', label, detail, value, on, opens = false, title, testId, onSelect, onMenu, children }: { icon: IconName; tone?: string | undefined; label: string; detail?: ReactNode; value?: string | undefined; on?: boolean | undefined; opens?: boolean; title?: string | undefined; testId?: string; onSelect(): void; onMenu?(at: { x: number; y: number }): void; children?: ReactNode }) {
  if (use(SheetContext) !== null)
    return (
      <SheetRow icon={<Icon name={icon} className={tone} />} label={label} detail={detail} value={value} {...(on === undefined ? {} : { toggle: true, checked: on })} onSelect={onSelect}>
        {children}
      </SheetRow>
    );
  return (
    <button
      type="button"
      role={on === undefined ? 'menuitem' : 'menuitemcheckbox'}
      aria-checked={on}
      aria-haspopup={opens ? 'menu' : undefined}
      aria-label={value === undefined ? label : `${label}: ${value}`}
      tabIndex={-1}
      data-testid={testId}
      title={title}
      onMouseDown={(event: MouseEvent) => event.preventDefault()}
      onClick={onSelect}
      onContextMenu={
        onMenu === undefined
          ? undefined
          : (event) => {
              event.preventDefault();
              onMenu({ x: event.clientX, y: event.clientY });
            }
      }
      className="flex w-full flex-none items-center gap-2.5 px-3 py-1.5 text-left text-base outline-none hover:bg-hover focus:bg-hover"
    >
      <Icon name={icon} className={`size-3.5 flex-none ${tone}`} />
      <span className="flex min-w-0 flex-1 flex-col">
        <span className="text-text">{label}</span>
        {detail !== undefined && detail !== null && detail !== '' && <span className="text-xs text-faint">{detail}</span>}
      </span>
      {value !== undefined && <span className="max-w-[50%] flex-none truncate font-mono text-xs text-muted">{value}</span>}
      {on !== undefined && <Mark kind="switch" on={on} />}
      {opens && <Icon name="right" className="size-3 flex-none text-faint" />}
    </button>
  );
}
