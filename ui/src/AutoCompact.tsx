import { createContext, use, useEffect, useState, type MouseEvent } from 'react';
import type { AutoCompactProps } from '@harness/extension-api';
import { compactChoices, compactLabel, compactSize, defaultCompactWindow, parseCompactWindow, type CompactView, type CompactWindow } from '@harness/protocol/compact';
import { choiceName, compactFace } from './compactFace.ts';
import { Frame, rowLook } from './PromptRow.tsx';
import { Icon } from './icons.tsx';

type Compact = { views: Readonly<Record<string, CompactView>>; global: CompactWindow; set(sessionId: string, value: CompactWindow | null): void; setDefault(value: CompactWindow): void };

export const CompactContext = createContext<Compact>({ views: {}, global: defaultCompactWindow, set: () => {}, setDefault: () => {} });

const keepFocus = (event: MouseEvent): void => event.preventDefault();

const plain = (on: boolean, inner = false): string => `cursor-pointer px-3 py-1 text-[12.5px] ${rowLook(on)} ${inner ? 'pl-6' : ''}`;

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
        className="mx-3 my-1 h-6 rounded-[2px] border border-line2 bg-field px-1.5 font-mono text-[12px] text-text outline-none"
      />
      {bad && (
        <p role="alert" className="px-3 text-[11.5px] text-red">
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
        <div key={String(choice)} role="option" tabIndex={-1} aria-selected={choice === current} onMouseDown={keepFocus} onClick={() => onPick(choice)} className={plain(choice === current, inner)}>
          {choiceName(choice)}
          {choice === tagged && <span className="ml-1.5 text-faint">default</span>}
        </div>
      ))}
      <div role="option" tabIndex={-1} aria-selected={!listed} onMouseDown={keepFocus} onClick={() => setCustom(true)} className={plain(!listed, inner)}>
        Custom…
        {!listed && <span className="ml-1.5 text-faint">{compactLabel(current)}</span>}
      </div>
      {custom && <SizeField onPick={onPick} />}
    </>
  );
}

function CompactMenu({ own, global, onPick, onDefault, onClose }: { own: CompactWindow | null; global: CompactWindow; onPick(value: CompactWindow | null): void; onDefault(value: CompactWindow): void; onClose(): void }) {
  const [more, setMore] = useState(false);
  return (
    <Frame title="Auto-compact window" wide onClose={onClose}>
      <div role="listbox" aria-label="Auto-compact windows">
        {own !== null && (
          <div role="option" tabIndex={-1} aria-selected={false} onMouseDown={keepFocus} onClick={() => onPick(null)} className={plain(false)}>
            Follow the default
            <span className="ml-1.5 text-faint">{compactLabel(global)}</span>
          </div>
        )}
        <Choices current={own ?? global} inner={false} tagged={global} onPick={onPick} />
        <div role="option" tabIndex={-1} aria-selected={false} aria-expanded={more} onMouseDown={keepFocus} onClick={() => setMore(!more)} className={`${plain(false)} flex items-center justify-between border-t border-line`}>
          Default for all Sessions
          <span aria-hidden="true" className="text-faint">{`${compactLabel(global)} ${more ? '▾' : '▸'}`}</span>
        </div>
        {more && <Choices current={global} inner onPick={onDefault} />}
      </div>
      <p className="border-t border-line px-3 pt-1.5 text-[11.5px] text-faint">The Session compacts near this size, or near the window of its model when that is smaller.</p>
    </Frame>
  );
}

export function AutoCompact({ sessionId, look }: AutoCompactProps) {
  const { views, global, set, setDefault } = use(CompactContext);
  const [open, setOpen] = useState(false);
  const view = views[sessionId];
  const own = view?.own ?? null;
  const point = view?.point ?? null;
  const { value, face, next, title } = compactFace(view, global);
  const close = (): void => setOpen(false);
  const pick = (next: CompactWindow | null): void => {
    close();
    if (next === own || (own === null && next === global)) return;
    set(sessionId, next);
  };
  const menu = open && (
    <CompactMenu
      own={own}
      global={global}
      onPick={pick}
      onDefault={(next) => {
        close();
        if (next !== global) setDefault(next);
      }}
      onClose={close}
    />
  );
  if (look === 'row') {
    return (
      <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
        <span className="text-muted">Auto-compact window</span>
        <span className="relative">
          <button type="button" aria-label="Auto-compact window" aria-expanded={open} title={title} onMouseDown={keepFocus} onClick={() => setOpen(!open)} className="hover-lift h-6 rounded-[2px] border border-line2 px-1.5 font-mono text-[11px] text-muted">
            {`${compactLabel(value)} · ${own === null ? 'default' : 'this Session'}`}
          </button>
          {menu}
        </span>
        {point !== null && <span className="text-muted">{`compacts at ${compactSize(point)}`}</span>}
        {next !== null && <span className="basis-full text-faint">{next}</span>}
      </div>
    );
  }
  return (
    <span className="relative flex-none @max-[28rem]/prompt:hidden">
      <button
        type="button"
        data-testid="compact-chip"
        aria-label={`Auto-compact window: ${face ?? 'Auto'}`}
        aria-expanded={open}
        title={title}
        onMouseDown={keepFocus}
        onClick={() => setOpen(!open)}
        className="hover-lift flex h-6 items-center gap-1 rounded-[2px] border border-line2 px-1.5 font-mono text-[11px] text-muted"
      >
        <Icon name="compact" className="size-3.5 flex-none" />
        {face}
        {next !== null && <span data-testid="compact-pending" className="size-1.5 flex-none rounded-full bg-acc" />}
      </button>
      {menu}
    </span>
  );
}
