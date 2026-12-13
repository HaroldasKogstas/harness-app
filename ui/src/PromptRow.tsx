import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { effortLevels, modelName, noModels, permissionModes, plainModel, type LaunchChange, type ModelList, type ModelRow } from '@harness/protocol/launch';
import { useOpenToRoom } from './float.ts';
import { usePopup } from './popups.ts';
import { Wait } from './Wait.tsx';
import { Checkbox } from './controls.tsx';

export type RowMenu = 'mode' | 'model' | 'effort';

export type RowValues = { permissionMode: string | null; model: string | null; effort: string | null; fastMode?: boolean };

export const cacheNoteTokens = 100_000;

export const nextMode = (mode: string | null): (typeof permissionModes)[number] => permissionModes[(permissionModes.indexOf((mode ?? 'default') as (typeof permissionModes)[number]) + 1) % permissionModes.length] ?? 'default';

export const tokens = (size: number): string => (size >= 1000 ? `${Math.round(size / 1000)}k` : String(size));

export function Frame({ title, wide = false, onClose, children }: { title: string; wide?: boolean; onClose(): void; children: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  useOpenToRoom(ref);
  usePopup(onClose, () => [ref.current?.parentElement]);
  return (
    <div ref={ref} className={`absolute bottom-full left-0 z-20 mb-1.5 flex flex-col overflow-y-auto rounded-[3px] border border-line2 bg-raised py-1 shadow-(--shadow-float) ${wide ? 'w-64' : 'min-w-56'}`}>
      <div className="flex-none px-3 pt-0.5 pb-1 text-[12px] text-faint">{title}</div>
      {children}
    </div>
  );
}

export function Menu({ title, label, options, current, onPick, onClose }: { title: string; label: string; options: readonly string[]; current: string; onPick(value: string): void; onClose(): void }) {
  return (
    <Frame title={title} onClose={onClose}>
      <div role="listbox" aria-label={label}>
        {options.map((option) => (
          <div
            key={option}
            role="option"
            aria-selected={option === current}
            onMouseDown={(event) => event.preventDefault()}
            onClick={() => onPick(option)}
            className={`cursor-pointer px-3 py-1 font-mono text-[12px] ${option === current ? 'bg-tint text-text' : 'text-muted hover:bg-hover'}`}
          >
            {option}
          </div>
        ))}
      </div>
    </Frame>
  );
}

function OtherModel({ onPick }: { onPick(model: string): void }) {
  const [text, setText] = useState('');
  const [before] = useState(() => document.activeElement);
  useEffect(
    () => () => {
      if ((document.activeElement === null || document.activeElement === document.body) && before instanceof HTMLElement) before.focus();
    },
    [before],
  );
  return (
    <input
      data-own-keys
      autoFocus
      aria-label="Model ID"
      placeholder="Model ID"
      value={text}
      onChange={(event) => setText(event.target.value)}
      onKeyDown={(event) => {
        if (event.key === 'Enter' && text.trim() !== '') onPick(text.trim());
      }}
      className="mx-3 my-1 h-6 rounded-[2px] border border-line2 bg-field px-1.5 font-mono text-[12px] text-text outline-none"
    />
  );
}

export function ModelMenu({ models, current, onPick, onClose, children }: { models: ModelList; current: string; onPick(model: string): void; onClose(): void; children: ReactNode }) {
  const id = plainModel(current, models.resolve);
  const [more, setMore] = useState(() => models.more.some((row) => row.id === id));
  const [other, setOther] = useState(false);
  const list = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    list.current?.querySelector('[aria-selected="true"]')?.scrollIntoView?.({ block: 'nearest' });
  }, []);
  const plain = (on: boolean): string => `cursor-pointer px-3 py-1 text-[12.5px] ${on ? 'bg-tint text-text' : 'text-muted hover:bg-hover'}`;
  const row = (model: ModelRow, inner: boolean): ReactNode => (
    <div
      key={model.id}
      role="option"
      aria-label={model.name}
      aria-selected={model.id === id}
      title={model.id}
      onMouseDown={(event) => event.preventDefault()}
      onClick={() => onPick(model.id)}
      className={`${plain(model.id === id)} ${inner ? 'pl-6' : ''}`}
    >
      {model.name}
      {model.note !== '' && <div className="text-[11px] text-faint">{model.note}</div>}
    </div>
  );
  return (
    <Frame title="Model" wide onClose={onClose}>
      <div ref={list} role="listbox" aria-label="Models">
        {models.top.map((model) => row(model, false))}
        {models.more.length > 0 && (
          <div role="option" aria-selected={false} aria-expanded={more} onMouseDown={(event) => event.preventDefault()} onClick={() => setMore(!more)} className={`${plain(false)} flex items-center justify-between`}>
            More models
            <span aria-hidden="true" className="text-faint">
              {more ? '▾' : '▸'}
            </span>
          </div>
        )}
        {more && models.more.map((model) => row(model, true))}
        <div role="option" aria-selected={false} onMouseDown={(event) => event.preventDefault()} onClick={() => setOther(true)} className={plain(false)}>
          Other…
        </div>
      </div>
      {other && <OtherModel onPick={onPick} />}
      {children}
    </Frame>
  );
}

export function PromptRow({
  values,
  defaults,
  models = noModels,
  context = null,
  waiting = false,
  after,
  open,
  onOpen,
  onChange,
}: {
  values: RowValues;
  defaults: RowValues;
  models?: ModelList;
  context?: number | null;
  waiting?: boolean;
  after?: ReactNode;
  open: RowMenu | null;
  onOpen(menu: RowMenu | null): void;
  onChange(change: LaunchChange): void;
}) {
  const shown = (key: 'permissionMode' | 'model' | 'effort'): string => values[key] ?? defaults[key] ?? 'default';
  const close = (): void => onOpen(null);
  const chip = (menu: RowMenu, label: string, value: string): ReactNode => (
    <button
      type="button"
      aria-label={`${label}: ${value}`}
      aria-expanded={open === menu}
      onMouseDown={(event) => event.preventDefault()}
      onClick={() => onOpen(open === menu ? null : menu)}
      className="hover-lift h-6 max-w-full truncate rounded-[2px] border border-line2 px-2 font-mono text-[11px] text-muted"
    >
      {value}
      {menu === 'model' && values.fastMode === true ? ' · fast' : ''}
    </button>
  );
  const pick = (change: LaunchChange): void => {
    onChange(change);
    onOpen(null);
  };
  const place = waiting ? 'invisible relative min-w-0' : 'relative min-w-0';
  return (
    <div data-testid="prompt-row" className="relative flex min-w-0 items-center gap-1.5">
      {waiting && <Wait text="Reading the model and the mode…" className="absolute inset-y-0 left-0 font-mono text-[11px]" />}
      <span className={place} aria-hidden={waiting || undefined}>
        {chip('mode', 'Permission mode', shown('permissionMode'))}
        {open === 'mode' && <Menu title="Permission mode" label="Permission modes" options={permissionModes} current={shown('permissionMode')} onPick={(mode) => pick({ permissionMode: mode as (typeof permissionModes)[number] })} onClose={close} />}
      </span>
      <span className={place} aria-hidden={waiting || undefined}>
        {chip('model', 'Model', modelName(shown('model'), models))}
        {open === 'model' && (
          <ModelMenu models={models} current={shown('model')} onPick={(model) => pick({ model })} onClose={close}>
            {values.fastMode !== undefined && (
              <Checkbox checked={values.fastMode} onChange={(fastMode) => onChange({ fastMode })} className="border-t border-line px-3 pt-1.5 text-[12px] text-muted">
                Fast mode
              </Checkbox>
            )}
            {context !== null && context > cacheNoteTokens && (
              <p role="note" className="max-w-64 border-t border-line px-3 pt-1.5 text-[11.5px] text-faint">
                A model switch reads the whole context again ({tokens(context)} tokens), with no cache.
              </p>
            )}
          </ModelMenu>
        )}
      </span>
      <span className={place} aria-hidden={waiting || undefined}>
        {chip('effort', 'Effort', shown('effort'))}
        {open === 'effort' && <Menu title="Effort" label="Effort levels" options={effortLevels} current={shown('effort')} onPick={(effort) => pick({ effort: effort as (typeof effortLevels)[number] })} onClose={close} />}
      </span>
      {after}
      <span data-testid="attach-place" className="contents" />
    </div>
  );
}
