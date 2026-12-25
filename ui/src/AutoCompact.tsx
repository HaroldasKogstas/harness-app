import { createContext, use, useEffect, useState, type MouseEvent } from 'react';
import type { AutoCompactProps } from '@harness/extension-api';
import { compactChoices, compactLabel, compactSize, defaultCompactWindow, parseCompactWindow, type CompactView, type CompactWindow } from '@harness/protocol/compact';
import { choiceName, compactFace } from './compactFace.ts';
import { Frame } from './PromptRow.tsx';
import { Icon } from './icons.tsx';
import { OptionRow, PickRow, SizeText, toggleClass, ToggleSize, useRowLook } from './rowLook.tsx';

type Compact = { views: Readonly<Record<string, CompactView>>; global: CompactWindow; set(sessionId: string, value: CompactWindow | null): void; setDefault(value: CompactWindow): void };

export const CompactContext = createContext<Compact>({ views: {}, global: defaultCompactWindow, set: () => {}, setDefault: () => {} });

const keepFocus = (event: MouseEvent): void => event.preventDefault();

function SizeField({ onPick }: { onPick(value: CompactWindow): void }) {
  const [text, setText] = useState('');
  const [bad, setBad] = useState(false);
  const [before] = useState(() => document.activeElement);
  useEffect(
    () => () => {
      if ((document.activeElement === null || document.activeElement === document.body) && before instanceof HTMLElement) before.focus();
    },
    [before],
  );
  return (
    <>
      <input
        data-own-keys
        autoFocus
        aria-label="Window size"
        placeholder="Such as 450k"
        value={text}
        onChange={(event) => {
          setText(event.target.value);
          setBad(false);
        }}
        onKeyDown={(event) => {
          if (event.key !== 'Enter') return;
          const value = parseCompactWindow(text);
          if (value === null) setBad(true);
          else onPick(value);
        }}
        className="pick-field mx-3 my-1 h-6 rounded-[2px] border border-line2 bg-field px-1.5 font-mono text-sm text-text outline-none"
      />
      {bad && (
        <p role="alert" className="pick-note px-3 text-sm text-red">
          A size from 100k to 1M, such as 450k
        </p>
      )}
    </>
  );
}

function Choices({ current, inner, tagged, onPick }: { current: CompactWindow; inner: boolean; tagged?: CompactWindow; onPick(value: CompactWindow): void }) {
  const [custom, setCustom] = useState(false);
  const listed = compactChoices.includes(current);
  return (
    <>
      {compactChoices.map((choice) => (
        <PickRow key={String(choice)} label={choiceName(choice)} value={choice === tagged ? 'default' : ''} on={choice === current} inner={inner} onSelect={() => onPick(choice)} />
      ))}
      <PickRow label="Custom…" value={listed ? '' : compactLabel(current)} on={!listed} inner={inner} stay onSelect={() => setCustom(true)} />
      {custom && <SizeField onPick={onPick} />}
    </>
  );
}

type CompactPicks = { own: CompactWindow | null; global: CompactWindow; onPick(value: CompactWindow | null): void; onDefault(value: CompactWindow): void };

function CompactList({ own, global, onPick, onDefault }: CompactPicks) {
  const [more, setMore] = useState(false);
  return (
    <>
      <div role="listbox" aria-label="Auto-compact windows">
        {own !== null && <PickRow label="Follow the default" value={compactLabel(global)} onSelect={() => onPick(null)} />}
        <Choices current={own ?? global} inner={false} tagged={global} onPick={onPick} />
        <PickRow label="Default for all Sessions" value={compactLabel(global)} opened={more} line onSelect={() => setMore(!more)} />
        {more && <Choices current={global} inner onPick={onDefault} />}
      </div>
      <p className="pick-note border-t border-line px-3 pt-1.5 text-sm text-faint">The Session compacts near this size, or earlier when its model holds less.</p>
    </>
  );
}

export function AutoCompact({ sessionId, look }: AutoCompactProps) {
  const { views, global, set, setDefault } = use(CompactContext);
  const rowLook = useRowLook();
  const [open, setOpen] = useState(false);
  const view = views[sessionId];
  const own = view?.own ?? null;
  const point = view?.point ?? null;
  const { value, face, next, title } = compactFace(view, global);
  const close = (): void => (rowLook.kind === 'row' ? rowLook.go(null) : setOpen(false));
  const pick = (next: CompactWindow | null): void => {
    close();
    if (next === own || (own === null && next === global)) return;
    set(sessionId, next);
  };
  const list = (
    <CompactList
      own={own}
      global={global}
      onPick={pick}
      onDefault={(next) => {
        close();
        if (next !== global) setDefault(next);
      }}
    />
  );
  const menu = open && (
    <Frame title="Auto-compact window" width="w-64" onClose={close}>
      {list}
    </Frame>
  );
  if (look === 'row') {
    return (
      <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
        <span className="text-muted">{point === null ? 'Auto-compact window' : `Compacts at ${compactSize(point)}`}</span>
        <span className="relative ml-auto">
          <button type="button" aria-label="Auto-compact window" aria-expanded={open} title={title} onMouseDown={keepFocus} onClick={() => setOpen(!open)} className="reach hover-lift h-6 rounded-[2px] border border-line2 px-1.5 font-mono text-xs text-muted">
            {`${compactLabel(value)} · ${own === null ? 'default' : 'this Session'}`}
          </button>
          {menu}
        </span>
        {next !== null && <span className="basis-full text-faint">{next}</span>}
      </div>
    );
  }
  if (rowLook.kind === 'mark') return null;
  if (rowLook.kind === 'size') {
    return (
      <ToggleSize icon="compact">
        {face !== null && <SizeText text={face} className="pl-1 font-mono text-xs" />}
        {next !== null && <span className="ml-1 size-1.5 flex-none" />}
      </ToggleSize>
    );
  }
  if (rowLook.kind === 'row') {
    if (rowLook.page === 'compact') return list;
    return rowLook.page === null ? <OptionRow icon="compact" label="Auto-compact" detail={next ?? (point === null ? 'The size at which the Session compacts' : `The Session compacts at ${compactSize(point)} tokens`)} value={compactLabel(value)} opens title={title} testId="compact-option" onSelect={() => rowLook.go('compact')}>{list}</OptionRow> : null;
  }
  return (
    <span className="relative flex-none">
      <button
        type="button"
        data-testid="compact-chip"
        aria-label={`Auto-compact window: ${face ?? 'Auto'}`}
        aria-expanded={open}
        title={title}
        onMouseDown={keepFocus}
        onClick={() => setOpen(!open)}
        className={`${toggleClass} border-line2 font-mono text-xs text-muted`}
      >
        <Icon name="compact" className="size-3.5 flex-none" />
        {face !== null && <span className="pl-1">{face}</span>}
        {next !== null && <span data-testid="compact-pending" className="ml-1 size-1.5 flex-none rounded-full bg-acc" />}
      </button>
      {menu}
    </span>
  );
}
