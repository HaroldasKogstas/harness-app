import { useEffect, useLayoutEffect, useRef, useState, type KeyboardEvent, type MouseEvent, type ReactNode } from 'react';
import { effortLevels, modeName, modeNote, modelName, noModels, permissionModes, plainModel, type LaunchChange, type ModelList, type ModelRow } from '@harness/protocol/launch';
import { touchFirst, usePhone } from './compact/mode.ts';
import { Sheet } from './compact/Sheet.tsx';
import { useOpenToRoom } from './float.ts';
import { Icon } from './icons.tsx';
import { useKeys } from './keys.tsx';
import { usePopup } from './popups.ts';
import { effortWord, rowLabels, useRowFit } from './rowFit.ts';
import { OptionMark, OptionRow, PickRow, RowLookContext, SizeText, wordClass, type OptionPage, type RowLook } from './rowLook.tsx';
import { Wait } from './Wait.tsx';
import { Checkbox, useFitRight } from './controls.tsx';

export type RowMenu = 'mode' | 'model' | 'effort' | 'options';

export type RowValues = { permissionMode: string | null; model: string | null; effort: string | null; fastMode?: boolean };

export const cacheNoteTokens = 100_000;

export function nextMode(mode: string | null): (typeof permissionModes)[number] {
  const next = permissionModes[(permissionModes.indexOf((mode ?? 'default') as (typeof permissionModes)[number]) + 1) % permissionModes.length] ?? 'default';
  return next === 'bypassPermissions' ? nextMode(next) : next;
}

export const tokens = (size: number): string => (size >= 1000 ? `${Math.round(size / 1000)}k` : String(size));

const keepFocus = (event: MouseEvent): void => event.preventDefault();

type FrameProps = { title: string; width?: string; page?: string; onBack?: (() => void) | undefined; onClose(): void; onEscape?: () => void; children: ReactNode };

export function Frame(props: FrameProps) {
  if (!usePhone()) return <FrameBox {...props} />;
  return (
    <Sheet label={props.title} title={props.title} onClose={props.onClose}>
      {props.children}
    </Sheet>
  );
}

function FrameBox({ title, width = 'min-w-56', page = '', onBack, onClose, onEscape = onClose, children }: FrameProps) {
  const ref = useRef<HTMLDivElement>(null);
  const [before] = useState(() => document.activeElement);
  useOpenToRoom(ref);
  useFitRight(ref);
  usePopup(onClose, () => [ref.current?.parentElement], onEscape);
  const options = (): HTMLElement[] => [...(ref.current?.querySelectorAll<HTMLElement>('[role="option"], [role^="menuitem"]') ?? [])];
  const chosen = (): HTMLElement | undefined => options().find((option) => option.getAttribute('aria-selected') === 'true');
  useLayoutEffect(() => void chosen()?.scrollIntoView?.({ block: 'nearest' }), [page]);
  useEffect(() => {
    if (!touchFirst()) (chosen() ?? options()[0])?.focus({ preventScroll: true });
  }, [page]);
  useEffect(
    () => () => {
      if ((document.activeElement === null || document.activeElement === document.body) && before instanceof HTMLElement) before.focus();
    },
    [before],
  );
  const key = (event: KeyboardEvent<HTMLDivElement>): void => {
    const all = options();
    const at = all.indexOf(event.target as HTMLElement);
    if (at < 0 || event.ctrlKey || event.altKey || event.metaKey) return;
    if (event.key.length === 1 && event.key !== ' ' && before instanceof HTMLElement && (before.isContentEditable || before instanceof HTMLInputElement)) {
      before.focus();
      return onClose();
    }
    const to = { ArrowDown: all[at + 1] ?? all[0], ArrowUp: all[at - 1] ?? all.at(-1), Home: all[0], End: all.at(-1) }[event.key];
    if (to !== undefined) to.focus();
    else if (event.key === 'ArrowLeft' && onBack !== undefined) onBack();
    else if (event.key === 'Enter' || event.key === ' ' || (event.key === 'ArrowRight' && all[at]?.getAttribute('aria-haspopup') === 'menu')) all[at]?.click();
    else return;
    event.preventDefault();
  };
  return (
    <div ref={ref} data-own-keys onKeyDown={key} className={`absolute bottom-full left-0 z-20 mb-1.5 flex flex-col overflow-y-auto rounded-[3px] border border-line2 bg-raised py-1 shadow-(--shadow-float) ${onBack === undefined ? '' : 'scroll-pt-8'} ${width}`}>
      <div className={`flex flex-none items-center gap-1 bg-raised px-3 pt-0.5 pb-1 text-sm text-faint ${onBack === undefined ? '' : 'sticky -top-1 z-10'}`}>
        {onBack !== undefined && (
          <button type="button" tabIndex={-1} aria-label="Back to the options" onMouseDown={keepFocus} onClick={onBack} className="row-back -ml-1.5 flex size-6 flex-none items-center justify-center rounded-[3px] text-muted hover:bg-hover hover:text-text">
            <Icon name="right" className="size-3.5 -scale-x-100" />
          </button>
        )}
        {title}
      </div>
      {children}
    </div>
  );
}

function Choices({ label, options, current, onPick }: { label: string; options: readonly string[]; current: string; onPick(value: string): void }) {
  return (
    <div role="listbox" aria-label={label}>
      {options.map((option) => (
        <PickRow key={option} mono label={option} on={option === current} onSelect={() => onPick(option)} />
      ))}
    </div>
  );
}

export function Menu({ title, onClose, ...choices }: { title: string; label: string; options: readonly string[]; current: string; onPick(value: string): void; onClose(): void }) {
  return (
    <Frame title={title} onClose={onClose}>
      <Choices {...choices} />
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
      className="pick-field mx-3 my-1 h-6 rounded-[2px] border border-line2 bg-field px-1.5 font-mono text-sm text-text outline-none"
    />
  );
}

function ModelChoices({ models, current, onPick, children }: { models: ModelList; current: string; onPick(model: string): void; children: ReactNode }) {
  const id = plainModel(current, models.resolve);
  const [more, setMore] = useState(() => models.more.some((row) => row.id === id));
  const [other, setOther] = useState(false);
  const row = (model: ModelRow, inner: boolean): ReactNode => <PickRow key={model.id} label={model.name} detail={model.note} name={model.name} title={model.id} on={model.id === id} inner={inner} onSelect={() => onPick(model.id)} />;
  return (
    <>
      <div role="listbox" aria-label="Models">
        {models.top.map((model) => row(model, false))}
        {models.more.length > 0 && <PickRow label="More models" opened={more} onSelect={() => setMore(!more)} />}
        {more && models.more.map((model) => row(model, true))}
        <PickRow label="Other…" stay onSelect={() => setOther(true)} />
      </div>
      {other && <OtherModel onPick={onPick} />}
      {children}
    </>
  );
}

export function ModelMenu({ onClose, ...choices }: { models: ModelList; current: string; onPick(model: string): void; onClose(): void; children: ReactNode }) {
  return (
    <Frame title="Model" width="w-64" onClose={onClose}>
      <ModelChoices {...choices} />
    </Frame>
  );
}

const pageTitles: Record<OptionPage, string> = { mode: 'Permission mode', model: 'Model', effort: 'Effort', compact: 'Auto-compact window', remote: 'Remote Control' };

const markLook: RowLook = { kind: 'mark' };

const sizeLook: RowLook = { kind: 'size' };

const copyLine = 'flex w-max items-center gap-1.5';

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
  const modeId = shown('permissionMode');
  const mode = modeName(modeId);
  const model = modelName(shown('model'), models);
  const effort = shown('effort');
  const fast = values.fastMode === true;
  const row = useRef<HTMLDivElement>(null);
  const sizes = useRef<HTMLSpanElement>(null);
  const labels = rowLabels(modeId, model, effort);
  const phone = usePhone();
  const fits = useRowFit(row, sizes, labels.length + 2);
  const fit = phone ? Math.max(2, fits) : fits;
  const narrow = fit > 1;
  const [inner, setInner] = useState<OptionPage | null>(null);
  const [deep, setDeep] = useState(false);
  const page = open === 'options' ? inner : open;
  const close = (): void => onOpen(null);
  useEffect(() => {
    if (open !== null) return;
    setInner(null);
    setDeep(false);
  }, [open]);
  useEffect(() => {
    if (fit === 0 && open === 'options') onOpen(null);
  }, [fit, open]);
  const go = (to: OptionPage | null): void => {
    setInner(to === 'compact' || to === 'remote' ? to : null);
    setDeep(to !== null);
    onOpen(to === 'mode' || to === 'model' || to === 'effort' ? to : 'options');
  };
  const back = (): void => go(null);
  const keys = useKeys();
  const hover = (label: string, value: string, action: string): string => `${label}: ${value}${keys(action)[0] === undefined ? '' : `  ${keys(action)[0]}`}`;
  const pick = (change: LaunchChange): void => {
    onChange(change);
    if (deep || (phone && open === 'options')) back();
    else close();
  };
  const modes = (
    <div role="listbox" aria-label="Permission modes">
      {permissionModes.map((option) => (
        <PickRow key={option} mono label={modeName(option)} detail={modeNote(option)} name={modeName(option)} on={option === modeId} onSelect={() => pick({ permissionMode: option })} />
      ))}
    </div>
  );
  const efforts = <Choices label="Effort levels" options={effortLevels} current={effort} onPick={(next) => pick({ effort: next as (typeof effortLevels)[number] })} />;
  const modelChoices = (withFast: boolean): ReactNode => (
    <ModelChoices models={models} current={shown('model')} onPick={(next) => pick({ model: next })}>
      {withFast &&
        values.fastMode !== undefined &&
        (phone ? (
          <OptionRow icon="zap" tone={fast ? 'text-acc2' : undefined} label="Fast mode" on={fast} onSelect={() => onChange({ fastMode: !fast })} />
        ) : (
          <Checkbox checked={values.fastMode} onChange={(fastMode) => onChange({ fastMode })} className="border-t border-line px-3 pt-1.5 text-sm text-muted">
            Fast mode
          </Checkbox>
        ))}
      {context !== null && context > cacheNoteTokens && (
        <p role="note" className="pick-note border-t border-line px-3 pt-1.5 text-sm text-faint">
          A model switch reads the whole context again ({tokens(context)} tokens), with no cache.
        </p>
      )}
    </ModelChoices>
  );
  const chip = (menu: 'mode' | 'model' | 'effort', label: string, value: string, width: string, choices: () => ReactNode): ReactNode => (
    <span className={waiting ? 'invisible relative flex-none' : 'relative flex-none'} aria-hidden={waiting || undefined}>
      <button type="button" aria-label={`${label}: ${value}`} title={hover(label, value, `prompt.${menu}Menu`)} aria-expanded={open === menu} onMouseDown={keepFocus} onClick={() => onOpen(open === menu ? null : menu)} className={wordClass}>
        {menu === 'effort' ? effortWord(value) : value}
        {menu === 'model' && fast ? ' · fast' : ''}
      </button>
      {open === menu && (
        <Frame title={label} width={width} onClose={close}>
          {choices()}
        </Frame>
      )}
    </span>
  );
  const marks = (dot = false, one = true): ReactNode => (
    <span data-dot={dot || undefined} className="row-marks">
      {one && fast && <OptionMark icon="zap" />}
      <RowLookContext value={markLook}>{after}</RowLookContext>
    </span>
  );
  const words = [mode, `${model}${fast ? ' · fast' : ''}`, effortWord(effort)].map((text, index) => (
    <span key={index} className={wordClass}>
      <SizeText text={text} />
    </span>
  ));
  const face = labels[fit - 2] ?? { text: '', dot: true };
  const options = (
    <Frame title={page === null ? 'Options' : pageTitles[page]} width="w-80" page={page ?? ''} onBack={page === null ? undefined : back} onEscape={deep ? back : close} onClose={close}>
      {narrow && page === null && (
        <div role="menu" aria-label="Agent options" className={phone ? 'sheet-part' : 'mb-1 border-b border-line pb-1'}>
          <OptionRow icon="lock" label="Permission mode" value={mode} opens onSelect={() => go('mode')}>
            {modes}
          </OptionRow>
          <OptionRow icon="bot" label="Model" value={model} opens onSelect={() => go('model')}>
            {modelChoices(false)}
          </OptionRow>
          <OptionRow icon="gauge" label="Effort" value={effort} opens onSelect={() => go('effort')}>
            {efforts}
          </OptionRow>
          {values.fastMode !== undefined && <OptionRow icon="zap" tone={fast ? 'text-acc2' : undefined} label="Fast mode" on={fast} onSelect={() => onChange({ fastMode: !fast })} />}
        </div>
      )}
      {page === 'mode' && modes}
      {page === 'model' && modelChoices(false)}
      {page === 'effort' && efforts}
      <RowLookContext value={{ kind: 'row', page, go }}>
        <div role={page === null ? 'menu' : undefined} aria-label={page === null ? 'Session options' : undefined} className={phone ? 'sheet-part' : undefined}>
          {after}
        </div>
      </RowLookContext>
    </Frame>
  );
  return (
    <>
      <div ref={row} data-testid="prompt-row" data-form={narrow ? 'narrow' : fit === 1 ? 'middle' : 'wide'} className="relative flex flex-none items-center gap-1.5">
        {waiting && <Wait text={narrow ? 'Loading…' : 'Reading the model and the mode…'} className="absolute inset-y-0 left-0 font-mono text-xs whitespace-nowrap" />}
        {narrow ? (
          <span className={waiting ? 'invisible relative flex-none' : 'relative flex-none'} aria-hidden={waiting || undefined}>
            <button type="button" data-testid="options-chip" aria-label={`Options: ${mode}, ${model}, ${effort}`} title={`Permission mode ${mode} · Model ${model} · Effort ${effort}`} aria-haspopup="menu" aria-expanded={open !== null} onMouseDown={keepFocus} onClick={() => onOpen(open === null ? 'options' : null)} className={`${wordClass} row-one gap-1.5`}>
              {face.text === '' ? <Icon name="sliders" className="size-3.5 flex-none" /> : <span className="flex-none">{face.text}</span>}
              {marks(face.dot)}
              <Icon name="down" className="size-3 flex-none text-faint" />
            </button>
            {open !== null && options}
          </span>
        ) : (
          <>
            {chip('mode', 'Permission mode', mode, 'w-80', () => modes)}
            {chip('model', 'Model', model, 'w-64', () => modelChoices(true))}
            {chip('effort', 'Effort', effort, 'min-w-56', () => efforts)}
            {fit === 0 ? (
              <span className={waiting ? 'invisible contents' : 'contents'}>{after}</span>
            ) : (
              after !== undefined && (
                <span className={`relative flex-none ${waiting ? 'invisible' : ''}`}>
                  <button type="button" data-testid="more-options" aria-label="More options" title="More options" aria-haspopup="menu" aria-expanded={open === 'options'} onMouseDown={keepFocus} onClick={() => onOpen(open === 'options' ? null : 'options')} className={`${wordClass} gap-1.5`}>
                    {marks(false, false)}
                    <Icon name="dots" className="size-3.5 flex-none" />
                  </button>
                  {open === 'options' && options}
                </span>
              )
            )}
          </>
        )}
        <span data-testid="attach-place" className="contents" />
      </div>
      <span ref={sizes} data-testid="row-sizes" aria-hidden="true" inert className="pointer-events-none invisible absolute size-0 overflow-hidden">
        <span className={copyLine}>
          {words}
          <RowLookContext value={sizeLook}>{after}</RowLookContext>
        </span>
        <span className={copyLine}>
          {words}
          {after !== undefined && (
            <span className={`${wordClass} gap-1.5`}>
              {marks(false, false)}
              <Icon name="dots" className="size-3.5 flex-none" />
            </span>
          )}
        </span>
        {labels.map(({ text, dot }, index) => (
          <span key={index} className={copyLine}>
            <span className={`${wordClass} row-one gap-1.5`}>
              {text === '' ? <Icon name="sliders" className="size-3.5 flex-none" /> : <SizeText text={text} />}
              {marks(dot)}
              <Icon name="down" className="size-3 flex-none" />
            </span>
          </span>
        ))}
      </span>
    </>
  );
}
