import { createContext, use, useEffect, useLayoutEffect, useRef, useState, type CSSProperties, type KeyboardEvent, type ReactNode } from 'react';
import type { BuildsView } from '@harness/protocol/builds';
import type { UpdateChannel, UpdateState, UpdateStep } from '@harness/protocol/update';
import { compareTextLoose, sortRows, type SortValue } from '@harness/protocol/list-sort';
import { claudeCodeChoice, effortLevels, fileLinkPrompt, lastUsedChoice, modelName, noModels, type AccountStatus, type DefaultKey, type EngineFacts, type ModelList } from '@harness/protocol/launch';
import type { DialogKind } from '@harness/protocol/terminals';
import { compactChoices, compactLabel, compactMost, parseCompactWindow, type CompactWindow } from '@harness/protocol/compact';
import type { AutostartState } from '@harness/protocol';
import { mouseRows, type KeyContext, type KeyRow, type TerminalRule } from '@harness/protocol/keys';
import { agentsVideoOn, defaultSettings, dotLooks, engineSubagentLimit, flairNames, flairOn, isDefault, keepGoingMinuteChoices, keepWarmHourChoices, keepWarmMinuteChoices, liveLooks, pictureZoomSpeeds, previewHeights, statusRowLimit, tabDesigns, taskbarLooks, updateChecks, waterLooks, zoomSteps, type DotLook, type Flair, type LiveLook, type PageKey, type PageSettings, type PictureZoomSpeed, type PreviewHeight, type PromptTemplate, type SessionSort, type TabDesign, type TaskbarLook, type UpdateCheckPeriod, type WaterLook, type Zoom } from '@harness/protocol/settings';
import { Spinner } from './Spinner.tsx';
import { GlyphWater, ThinkingVideo } from './GlyphWater.tsx';
import { RunningDot, TasksIcon } from './StateDot.tsx';
import { KeepGoingMark } from './KeepGoingMark.tsx';
import { TabFace, tabFrame, type TabForm, type TabLabel, type TabMarks } from './TabStrip.tsx';
import { TaskbarPreview } from './TaskbarPreview.tsx';
import { DefaultChoice } from './DefaultChoice.tsx';
import { ExtensionSection, type Extensions } from './extensions.tsx';
import { useSearchBox } from './keys.tsx';
import { BusyButton, Wait } from './Wait.tsx';
import { SortHeader, useListSort } from './sortable.tsx';
import { Range, Select as Choice, Switch as Toggle } from './controls.tsx';
import { Icon, type IconName } from './icons.tsx';
import { useHandheld, usePhone } from './compact/mode.ts';
import { PhoneTitle } from './compact/screen.tsx';
import { SheetRow } from './compact/Sheet.tsx';
import { colorRows } from './ColorScheme.tsx';
import { matchesFilter, ResetUndo, SettingRow, SettingsFilter, SettingWords, SyncSwitches, wordsLeft, type OtherWords, type Undoable, useFocusBack } from './SettingRow.tsx';
import { arrived, templateError } from './promptTemplates.ts';
import { useTaps } from './compact/ScreenFacts.tsx';
import type { SlashCommand } from '@harness/protocol/slash';
import { day, fullTime, stamp } from '@harness/protocol/when';
import type { ExtensionAbout } from '@harness/extension-api';
import { deviceSettingNames, deviceSettingWords } from './devices/shares.ts';
import { remote } from './bridge.ts';
import { homeName, mayRun, maySet } from './remote/access.ts';
import { barAt, barColumns, setBar, type RailNode } from '@harness/protocol/rail-tree';
import { standardBar } from '@harness/protocol/scroll-bars';
import { AllScrollBars, ScrollBarRows } from './scrollBars.tsx';

export type Change = (key: PageKey, value?: unknown) => void;

export type Row = { name: string; words?: string; part?: string; changed: boolean; reset?(): void; control?: ReactNode; note?: ReactNode; below?: ReactNode; setting?: PageKey; desk?: true };

const PickedSettings = createContext<readonly string[] | null>(null);

export type GeneralFacts = { autostart: AutostartState | null | undefined; onAutostart(on: boolean): void; riderFound: string | null; onPickRider?: (() => void) | undefined; onRebuildIndex?(): void; models?: ModelList; commands?: readonly SlashCommand[]; adminSessions?: ReactNode; adminLog?: ReactNode; restartWaits?: ReactNode };

const noGeneral: GeneralFacts = { autostart: null, onAutostart: () => {}, riderFound: null, onPickRider: () => {} };

type Group = 'top' | 'look' | 'work' | 'panels' | 'pages' | 'app';

type Part = { id: string; name: string | null; names?: readonly string[]; words?: OtherWords; rows?(settings: PageSettings, change: Change, general: GeneralFacts): Row[]; extension?: Extensions['settingsSections'][number] };

type Section = { id: string; name: string; phoneName?: string; words?: string; line: string; phoneLine?: string; icon: IconName; group: Group; parts: readonly Part[] };

const groups: Array<[Group, string | null]> = [
  ['top', null],
  ['look', 'Look'],
  ['work', 'Chat and Sessions'],
  ['panels', 'Panels'],
  ['pages', 'Pages'],
  ['app', 'This app'],
];

const contexts: KeyContext[] = ['Whole window', 'Prompt box', 'Card', 'Session view', 'Chat view', 'Find bar', 'Diff pane', 'Diff comment', 'Terminal', 'Sidebar', 'Sidebar filter', 'Continue list', 'Menu', 'Pages', 'Search page', 'Git page', 'Image preview', 'Large view'];

const pictureZoomNames: Record<PictureZoomSpeed, string> = { 10: 'Slow', 25: 'Normal', 40: 'Fast', 60: 'Very fast' };

export const flairLabels: Record<Flair, string> = { origin: 'Origin', activity: 'Last activity', project: 'Project', worktree: 'Worktree', created: 'Created', device: 'Device', imported: 'Imported' };

const sortLabels: Record<SessionSort['by'], string> = { activity: 'Last activity', created: 'Created', viewed: 'Last viewed', length: 'Length', name: 'Name', device: 'Device' };

function directions(by: SessionSort['by']): [SessionSort['direction'], string][] {
  if (by === 'name') return [['asc', 'A to Z'], ['desc', 'Z to A']];
  if (by === 'length') return [['desc', 'Longest first'], ['asc', 'Shortest first']];
  if (by === 'device') return [['asc', 'This Device first'], ['desc', 'This Device last']];
  return [['desc', 'Newest first'], ['asc', 'Oldest first']];
}

function DirectionButton({ value, onChange }: { value: SessionSort; onChange(value: SessionSort): void }) {
  const word = directions(value.by).find(([direction]) => direction === value.direction)?.[1];
  return (
    <button type="button" aria-label={`Session sort direction: ${word}`} title={word} onClick={() => onChange({ ...value, direction: value.direction === 'asc' ? 'desc' : 'asc' })} className="btn btn-secondary h-7 w-7 px-0">
      <Icon name={value.direction === 'asc' ? 'arrowUp' : 'arrowDown'} />
    </button>
  );
}

function Select<T extends string | number>({ name, value, choices, disabled, onChange }: { name: string; value: T; choices: [T, string][]; disabled?: boolean; onChange(value: T): void }) {
  return <Choice label={name} value={value} options={choices.map(([choice, label]) => ({ value: choice, label }))} disabled={disabled} onChange={onChange} />;
}

function CompactWindowChoice({ value, onChange }: { value: CompactWindow; onChange(value: CompactWindow): void }) {
  const [text, setText] = useState<string | null>(null);
  const [bad, setBad] = useState(false);
  const [place, focusBack] = useFocusBack();
  const close = (): void => {
    focusBack();
    setText(null);
    setBad(false);
  };
  const save = (): void => {
    if (text === null || text.trim() === '') return close();
    const size = parseCompactWindow(text);
    if (size === null) return setBad(true);
    onChange(size);
    close();
  };
  const choices = [...compactChoices, ...(compactChoices.includes(value) ? [] : [value])].map((choice) => ({ value: String(choice), label: choice === compactMost ? '1M · full window' : compactLabel(choice) }));
  return (
    <span ref={place} className="contents">
      {bad && (
        <span role="alert" className="text-sm text-red">
          A size from 100k to 1M
        </span>
      )}
      {text !== null && (
        <input
          autoFocus
          aria-label="Custom Auto-compact window"
          placeholder="Such as 450k"
          className="chip w-32"
          value={text}
          onChange={(event) => {
            setText(event.target.value);
            setBad(false);
          }}
          onKeyDown={(event) => {
            if (event.key === 'Enter') save();
            if (event.key !== 'Escape') return;
            event.stopPropagation();
            close();
          }}
          onBlur={(event) => event.target.isConnected && text.trim() !== '' && save()}
        />
      )}
      <Choice
        label="Auto-compact window"
        value={text === null ? String(value) : 'other'}
        options={[...choices, { value: 'other', label: 'Other size…', line: true }]}
        onChange={(next) => {
          setBad(false);
          if (next === 'other') return setText('');
          setText(null);
          const picked = parseCompactWindow(next);
          if (picked !== null) onChange(picked);
        }}
      />
    </span>
  );
}

function More({ label, children }: { label: string; children: ReactNode }) {
  return (
    <details className="setting-more">
      <summary>
        <Icon name="right" className="size-3" />
        {label}
      </summary>
      <div className="flex max-w-[36rem] flex-col gap-1.5 pt-1.5 pb-1 pl-[18px] text-sm text-muted">{children}</div>
    </details>
  );
}

function Switch({ name, on, onChange }: { name: string; on: boolean; onChange(on: boolean): void }) {
  return <Toggle label={name} checked={on} onChange={onChange} />;
}

const phrasesOf = (text: string): string[] => text.split('\n').map((line) => line.trim()).filter((line) => line !== '');

function numberedLines(text: string): { count: number; rows: { line: string; number: number | null }[] } {
  let count = 0;
  const rows = text.split('\n').map((line) => ({ line, number: line.trim() === '' ? null : ++count }));
  return { count, rows };
}

function useTypedText(stored: string, matches: (text: string) => boolean) {
  const [text, setText] = useState(stored);
  const [typing, setTyping] = useState(false);
  const value = typing || matches(text) ? text : stored;
  return {
    value,
    onFocus: () => {
      setText(value);
      setTyping(true);
    },
    onBlur: () => setTyping(false),
    setText,
  };
}

function PhraseList({ value, onChange }: { value: readonly string[]; onChange(value: string[]): void }) {
  const { setText, ...typed } = useTypedText(value.join('\n'), (text) => JSON.stringify(phrasesOf(text)) === JSON.stringify(value));
  const area = useRef<HTMLTextAreaElement>(null);
  const sent = useRef(new Set<string>());
  const stored = JSON.stringify(value);
  useEffect(() => {
    if (sent.current.has(stored)) return;
    sent.current.clear();
    setText(value.join('\n'));
  }, [stored]);
  const [box, setBox] = useState({ top: 0, width: 0, height: 0 });
  const measure = (): void => {
    const element = area.current;
    if (element === null) return;
    const next = { top: element.scrollTop, width: element.clientWidth, height: element.clientHeight };
    setBox((current) => (current.top === next.top && current.width === next.width && current.height === next.height ? current : next));
  };
  useLayoutEffect(measure);
  useEffect(() => {
    if (area.current === null || typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(measure);
    observer.observe(area.current);
    return () => observer.disconnect();
  }, []);
  const lines = numberedLines(typed.value);
  const gutter = `${String(Math.max(lines.count, 1)).length}ch`;
  return (
    <span className="flex max-w-[28rem]">
      <span className="relative flex min-w-0 flex-1" style={{ '--gutter': gutter } as CSSProperties}>
        <textarea
          ref={area}
          aria-label="Activity phrases"
          spellCheck={false}
          className="numbered-area h-48 w-full resize-y rounded-[3px] border border-line2 bg-well py-1.5 pr-2.5 font-mono text-sm leading-[18px] text-text outline-none focus:border-acc-line"
          {...typed}
          onScroll={measure}
          onChange={(event) => {
            setText(event.target.value);
            sent.current.add(JSON.stringify(phrasesOf(event.target.value)));
            onChange(phrasesOf(event.target.value));
          }}
        />
        <div aria-hidden="true" className="numbered-lines font-mono text-sm leading-[18px]" style={{ width: box.width, height: box.height }}>
          <div style={{ transform: `translateY(${-box.top}px)` }}>
            {lines.rows.map(({ line, number }, index) => (
              <div key={index} data-number={number ?? undefined}>
                {line === '' ? ' ' : line}
              </div>
            ))}
          </div>
        </div>
      </span>
    </span>
  );
}

function KeepGoingPrompt({ value, onChange }: { value: string; onChange(value: string | undefined): void }) {
  const { setText, ...typed } = useTypedText(value, (text) => (text.trim() === '' ? defaultSettings.keepGoingPrompt : text.trim()) === value);
  return (
    <textarea
      aria-label="Keep-going Prompt"
      className="h-28 w-full resize-y rounded-[3px] border border-line2 bg-well px-2.5 py-1.5 text-base leading-[18px] text-text outline-none focus:border-acc-line"
      {...typed}
      onChange={(event) => {
        setText(event.target.value);
        onChange(event.target.value.trim() === '' ? undefined : event.target.value.trim());
      }}
    />
  );
}

function DeleteTemplate({ name, ask, onDelete }: { name: string; ask: boolean; onDelete(): void }) {
  const [asked, setAsked] = useState(false);
  return (
    <button type="button" aria-label={asked ? undefined : `Delete /${name}`} className={`btn btn-plain h-7 ${asked ? 'text-red' : 'text-muted'}`} onBlur={() => setAsked(false)} onClick={() => (ask && !asked ? setAsked(true) : (setAsked(false), onDelete()))}>
      {asked ? 'Delete it?' : 'Delete'}
    </button>
  );
}

let unsavedTemplates: readonly PromptTemplate[] | null = null;

function PromptTemplates({ value, commands, onChange }: { value: readonly PromptTemplate[]; commands: readonly SlashCommand[]; onChange(value: PromptTemplate[]): void }) {
  const [list, setList] = useState<PromptTemplate[]>(() => [...(unsavedTemplates ?? value)]);
  const typing = useRef(false);
  const saved = useRef({ list: value, sent: new Set<string>() });
  const added = useRef(false);
  const stored = JSON.stringify(value);
  useEffect(() => {
    const { list: before, sent } = saved.current;
    saved.current = { list: value, sent };
    if (typing.current && sent.has(stored)) return;
    sent.clear();
    setList((current) => (typing.current || unsavedTemplates !== null ? arrived(current, before, value) : [...value]));
  }, [stored]);
  const update = (next: PromptTemplate[]): void => {
    setList(next);
    const right = next.every((_, index) => templateError(next, index, commands) === null);
    unsavedTemplates = right ? null : next;
    if (!right) return;
    saved.current.sent.add(JSON.stringify(next));
    onChange(next);
  };
  const edit = (index: number, change: Partial<PromptTemplate>): void => update(list.map((item, place) => (place === index ? { ...item, ...change } : item)));
  return (
    <span
      className="flex flex-col gap-2"
      onFocus={() => {
        typing.current = true;
      }}
      onBlur={() => {
        typing.current = false;
      }}
    >
      {list.map((item, index) => {
        const error = templateError(list, index, commands);
        return (
          <span key={index} role="group" aria-label={`Prompt template ${index + 1}`} className="flex flex-col gap-1.5 rounded-[3px] border border-line p-2.5">
            <span className="flex items-center gap-2">
              <span className="font-mono text-acc2">/</span>
              <input aria-label="Template name" autoFocus={added.current && index === list.length - 1} placeholder="name" aria-invalid={error !== null} spellCheck={false} className="field h-7 w-56 min-w-0 px-2 font-mono text-base" value={item.name} onChange={(event) => edit(index, { name: event.target.value })} />
              <span className="flex-1" />
              <DeleteTemplate name={item.name} ask={item.text.trim() !== ''} onDelete={() => update(list.filter((_, place) => place !== index))} />
            </span>
            {error !== null && (
              <span role="alert" className={item.name === '' ? 'text-muted' : 'text-red'}>
                {error} The templates are saved when each name is right.
              </span>
            )}
            <textarea
              aria-label="Template text"
              spellCheck={false}
              rows={Math.min(14, Math.max(3, item.text.split('\n').length))}
              className="w-full resize-y rounded-[3px] border border-line2 bg-well px-2.5 py-1.5 font-mono text-sm leading-[18px] text-text outline-none focus:border-acc-line"
              value={item.text}
              onChange={(event) => edit(index, { text: event.target.value })}
            />
          </span>
        );
      })}
      <button
        type="button"
        className="btn btn-secondary h-7 self-start"
        onClick={() => {
          added.current = true;
          update([...list, { name: '', text: '' }]);
        }}
      >
        Add template
      </button>
    </span>
  );
}

const limitOf = (text: string): number | undefined | null => (text === '' ? undefined : Number.isSafeInteger(Number(text)) && Number(text) >= 1 ? Number(text) : null);

function SubagentLimit({ value, onChange }: { value: number | undefined; onChange(value: number | undefined): void }) {
  const { setText, ...typed } = useTypedText(value === undefined ? '' : String(value), (text) => limitOf(text) === value);
  return (
    <>
    {limitOf(typed.value) === null && <span role="alert" className="text-sm text-red">A number from 1</span>}
    <input
      aria-label="Subagent limit"
      inputMode="numeric"
      placeholder={String(engineSubagentLimit)}
      className="field h-7 w-20 px-2 text-right"
      {...typed}
      onChange={(event) => {
        const text = event.target.value.replace(/\D/g, '');
        setText(text);
        const next = limitOf(text);
        if (next !== null) onChange(next);
      }}
    />
    </>
  );
}

const lookNames: Record<LiveLook | 'none', string> = {
  breath: 'Breathing dot',
  ripple: 'Ripple',
  orbit: 'Orbit',
  wave: 'Wave',
  bars: 'Equalizer',
  arc: 'Arc',
  morph: 'Morph',
  heartbeat: 'Heartbeat',
  scan: 'Scan line',
  radar: 'Radar',
  ember: 'Ember',
  frame: 'Icon frame',
  none: 'None',
};

function LookGallery<T extends LiveLook | 'none'>({ name, looks, value, kind, onChange }: { name: string; looks: readonly T[]; value: T; kind: 'spinner' | 'dot' | 'taskbar'; onChange(look: T): void }) {
  const cells = useRef<Array<HTMLButtonElement | null>>([]);
  useEffect(() => {
    if (kind === 'taskbar' || typeof IntersectionObserver === 'undefined') return;
    const observer = new IntersectionObserver((entries) => {
      for (const entry of entries) entry.target.toggleAttribute('data-still', !entry.isIntersecting);
    });
    for (const cell of cells.current) if (cell !== null) observer.observe(cell);
    return () => observer.disconnect();
  }, [kind, looks]);
  const pick = (index: number): void => {
    const look = looks[Math.max(0, Math.min(looks.length - 1, index))];
    if (look === undefined) return;
    onChange(look);
    cells.current[looks.indexOf(look)]?.focus();
  };
  const key = (event: KeyboardEvent<HTMLDivElement>): void => {
    const at = looks.indexOf(value);
    const columns = Math.max(1, cells.current.filter((cell) => cell !== null && cell.offsetTop === cells.current[0]?.offsetTop).length);
    const moves: Record<string, number> = { ArrowLeft: at - 1, ArrowRight: at + 1, ArrowUp: at - columns, ArrowDown: at + columns, Home: 0, End: looks.length - 1 };
    const next = moves[event.key];
    if (next === undefined) return;
    event.preventDefault();
    if (next >= 0 && next < looks.length) pick(next);
  };
  return (
    <div role="radiogroup" aria-label={name} onKeyDown={key} className="grid grid-cols-[repeat(auto-fill,minmax(8.5rem,1fr))] gap-2">
      {looks.map((look, index) => (
        <button
          key={look}
          ref={(element) => {
            cells.current[index] = element;
          }}
          type="button"
          role="radio"
          aria-checked={look === value}
          aria-label={lookNames[look]}
          tabIndex={look === value ? 0 : -1}
          data-on={look === value || undefined}
          onClick={() => pick(index)}
          className="answer flex-col items-stretch gap-2.5"
        >
          <span className={`flex items-center justify-center gap-4 ${kind === 'taskbar' ? 'h-12' : 'h-6'}`}>
            {kind === 'taskbar' ? (
              <TaskbarPreview look={look as TaskbarLook} />
            ) : kind === 'dot' ? (
              <RunningDot look={look as DotLook} />
            ) : (
              ['size-2', 'size-3', 'size-3.5', 'size-5'].map((size) => <Spinner key={size} look={look as LiveLook} className={size} />)
            )}
          </span>
          <span className="flex items-center gap-2 text-base">
            <span className="radio-mark" data-on={look === value || undefined} />
            {lookNames[look]}
          </span>
        </button>
      ))}
    </div>
  );
}

const designNames: Record<TabDesign, string> = {
  classic: '1 · Classic',
  'top-row': '2 · Top row',
  'icon-row': '3 · Icons in a row',
  'one-line': '4 · One line',
  'marks-first': '5 · Marks first',
  edge: '6 · State edge',
};

const sampleLabel: TabLabel = { project: 'harness-experiments', name: 'Six designs of the Tab strip' };

const sampleMarks: TabMarks = {
  dot: <RunningDot />,
  icons: (
    <>
      <TasksIcon />
      <KeepGoingMark view={{ next: null, limit: null, blocked: null }} />
    </>
  ),
};

function TabSample({ design, form }: { design: TabDesign; form: TabForm }) {
  return (
    <span data-tab-design={design} data-tab-form={form} className={`flex min-w-0 ${form === 'squished' ? 'w-[168px]' : ''}`}>
      <span {...tabFrame({ active: true, focused: true, locked: true, label: sampleLabel })}>
        <TabFace label={sampleLabel} marks={sampleMarks} locked still />
      </span>
    </span>
  );
}

function TabDesignGallery({ value, onChange }: { value: TabDesign; onChange(design: TabDesign): void }) {
  const cells = useRef<Array<HTMLButtonElement | null>>([]);
  const pick = (index: number): void => {
    const design = tabDesigns[index];
    if (design === undefined) return;
    onChange(design);
    cells.current[index]?.focus();
  };
  const key = (event: KeyboardEvent<HTMLDivElement>): void => {
    const at = tabDesigns.indexOf(value);
    const moves: Record<string, number> = { ArrowLeft: at - 1, ArrowUp: at - 1, ArrowRight: at + 1, ArrowDown: at + 1, Home: 0, End: tabDesigns.length - 1 };
    const next = moves[event.key];
    if (next === undefined) return;
    event.preventDefault();
    pick(next);
  };
  return (
    <div role="radiogroup" aria-label="Tab design" onKeyDown={key} className="grid min-w-0 grid-cols-[repeat(auto-fill,minmax(min(20rem,100%),1fr))] gap-2">
      {tabDesigns.map((design, index) => (
        <button
          key={design}
          ref={(element) => {
            cells.current[index] = element;
          }}
          type="button"
          role="radio"
          aria-checked={design === value}
          aria-label={designNames[design]}
          tabIndex={design === value ? 0 : -1}
          data-on={design === value || undefined}
          onClick={() => pick(index)}
          className="answer min-w-0 flex-col items-stretch gap-2.5"
        >
          <span aria-hidden="true" className="flex flex-col gap-2 overflow-hidden">
            <TabSample design={design} form="expanded" />
            <TabSample design={design} form="squished" />
          </span>
          <span className="flex items-center gap-2 text-base">
            <span className="radio-mark" data-on={design === value || undefined} />
            {designNames[design]}
          </span>
        </button>
      ))}
    </div>
  );
}

const waterNames: Record<WaterLook, string> = {
  'waves-2': 'Waves 2 · reveal',
  'waves-1': 'Waves 1 · late glow',
  whiplash: 'Whiplash reveal',
  rain: 'Rain',
  ripples: 'Ripples',
  fire: 'Fire',
  life: 'Life',
  warp: 'Warp',
  drift: 'Drift',
  magnet: 'Magnet',
  storm: 'Storm',
  lava: 'Lava',
};

const waterHints: Record<WaterLook, string> = {
  'waves-2': 'A click drops a ring that lights the wave peaks as it passes',
  'waves-1': 'The first look: the wave peaks light up a moment after the ring',
  whiplash: 'A click drops a ring that shows the Whiplash clip for a few seconds',
  rain: 'Falling code. A click sends a pulse and a burst of fast streams',
  ripples: 'A pond of real waves. A click drops a stone',
  fire: 'Flames along the bottom edge. A click throws embers. Hold the mouse button to throw a steady stream',
  life: "Conway's Game of Life. A click plants a seed that grows",
  warp: 'A star field. A click jumps to warp toward the pointer',
  drift: 'Particles on slow currents. The pointer stirs them, and a click blows them apart',
  magnet: 'Iron filings around moving poles. The pointer is a pole, and a click drops one',
  storm: 'Slanted rain. A click calls lightning to the pointer',
  lava: 'A lava lamp. A click adds a hot blob',
};

const otherWords: Partial<Record<PageKey, string>> = {
  zoom: 'text font size bigger smaller larger scale',
  panelZoom: 'text font size',
  listSorts: 'order columns',
  defaultShell: 'terminal powershell pwsh bash cmd console',
  riderPath: 'editor ide open files in vs code',
  tabDesign: 'theme style',
  mergeTopBar: 'title bar header',
  spinnerAnimation: 'motion loading performance',
  runningDotAnimation: 'motion performance',
  taskbarAnimation: 'motion icon performance',
  glyphWater: 'motion water performance',
  glyphWaterLook: 'water rain ripples fire life warp magnet storm lava',
  thinkingVideo: 'motion performance',
  defaultTranscriptView: 'thinking verbose tool calls',
  proseWidth: 'text column line length wide',
  chatWrap: 'lines',
  spellCheck: 'language dictionary spelling',
  snippetWrap: 'code block word',
  snippetLineNumbers: 'code block',
  fileLinkPrompt: 'system links paths',
  harnessCommands: 'tools skills mcp plugin agents',
  activityPhrases: 'words thinking',
  defaultModel: 'opus sonnet haiku fable',
  defaultEffort: 'thinking reasoning',
  defaultPermissionMode: 'plan auto accept edits bypass ask allow',
  autoCompactWindow: 'context tokens compaction',
  subagentLimit: 'agents parallel',
  sessionNames: 'title rename',
  sessionNameModel: 'title haiku sonnet opus',
  keepWarmHours: 'cache',
  keepWarmMinutes: 'cache',
  grouping: 'folders',
  sessionSort: 'order',
  projectSort: 'order',
  showArchived: 'archive hidden',
  statusLine: 'statusline bottom bar',
  moduleOptions: 'right-click',
};

function simple<K extends PageKey>(settings: PageSettings, change: Change, key: K, name: string, control: (value: PageSettings[K], set: (value: PageSettings[K]) => void) => ReactNode, note?: ReactNode): Row {
  return { name, changed: !isDefault(key, settings[key]), reset: () => change(key, undefined), control: control(settings[key], (value) => change(key, value)), setting: key, ...(note === undefined ? {} : { note }), ...(otherWords[key] === undefined ? {} : { words: otherWords[key] }) };
}

const withOwnReset = ({ reset: _reset, ...row }: Row): Row => row;

export const flairPart = 'flairs';

const filterPart = 'filter';

function flairRows(settings: PageSettings, change: Change, devices: boolean): Row[] {
  const full = { ...defaultSettings, ...settings };
  const without = (flair: Flair) => Object.fromEntries(Object.entries(settings.flairs).filter(([name]) => name !== flair));
  return flairNames.filter((flair) => devices || flair !== 'device' || settings.flairs.device !== undefined).map((flair) => {
    const name = flairLabels[flair];
    const set = (on: boolean): void => {
      const rest = without(flair);
      change('flairs', { ...rest, [flair]: on });
    };
    return { name, words: 'flair', part: flairPart, changed: settings.flairs[flair] !== undefined, reset: () => change('flairs', Object.keys(without(flair)).length === 0 ? undefined : without(flair)), control: <Switch name={name} on={flairOn(full, flair)} onChange={set} /> };
  });
}

const generalRows = (settings: PageSettings, change: Change, general: GeneralFacts): Row[] => [
  {
    name: 'Autostart',
    words: 'startup login boot start launch with windows',
    changed: general.autostart != null && general.autostart !== 'on',
    reset: () => general.onAutostart(true),
    note: general.autostart === 'off-in-task-manager' ? 'Turned off in Task Manager.' : general.autostart === null ? (general.onPickRider === undefined ? 'Only the window on the PC itself can change this.' : 'Not known.') : 'Starts the Harness when you sign in to Windows.',
    control: general.autostart === undefined ? <Wait text="Reading the autostart entry…" /> : <Toggle label="Autostart" checked={general.autostart === 'on'} disabled={general.autostart === null} onChange={general.onAutostart} />,
    desk: true,
  },
  { ...simple(settings, change, 'zoom', 'Zoom', (value, set) => <Select name="Zoom" value={value} choices={zoomSteps.map((step): [Zoom, string] => [step, `${step}%`])} onChange={set} />), desk: true },
  {
    ...withOwnReset(
      simple(
        settings,
        change,
        'panelZoom',
        'Panel zooms',
        (value) => (
          <button type="button" className="btn btn-secondary" disabled={isDefault('panelZoom', value)} onClick={() => change('panelZoom', undefined)}>
            Reset panel zooms
          </button>
        ),
        'Ctrl+wheel over a panel zooms only that panel.',
      ),
    ),
    desk: true,
  },
  withOwnReset(
    simple(
      settings,
      change,
      'listSorts',
      'List sorts',
      (value) => (
        <button type="button" className="btn btn-secondary" disabled={Object.keys(value).length === 0} onClick={() => change('listSorts', undefined)}>
          Reset list sorts
        </button>
      ),
      'A list keeps the sort that you pick in its column heads.',
    ),
  ),
];

const programRows = (settings: PageSettings, change: Change, general: GeneralFacts): Row[] => [
  simple(settings, change, 'defaultShell', 'Default shell', (value, set) => (
    <Select name="Default shell" value={value} choices={[['powershell', 'Windows PowerShell'], ['git-bash', 'Git Bash'], ['cmd', 'Command Prompt']]} onChange={set} />
  ), 'Runs in each new Terminal.'),
  {
    ...simple(settings, change, 'riderPath', 'Rider path', () => general.onPickRider !== undefined && (
      <button type="button" aria-label="Pick rider64.exe" className="btn btn-secondary" onClick={general.onPickRider}>
        Pick…
      </button>
    ), settings.riderPath ?? general.riderFound ?? 'No rider64.exe found'),
    desk: true,
  },
];

export const sidebarRows = (settings: PageSettings, change: Change, devices: boolean, narrow = false): Row[] => [
  simple(settings, change, 'grouping', 'Grouping', (value, set) => (
    <Select name="Grouping" value={value} choices={([['project', 'By Project'], ['device', 'By Device'], ['none', 'None']] as [PageSettings['grouping'], string][]).filter(([choice]) => devices || choice !== 'device' || value === 'device')} onChange={set} />
  )),
  simple(settings, change, 'sessionSort', 'Session sort', (value, set) => (
    <>
      <Select name="Session sort" value={value.by} choices={(Object.entries(sortLabels) as [SessionSort['by'], string][]).filter(([by]) => devices || by !== 'device' || value.by === 'device')} onChange={(by) => set({ by, direction: by === 'name' || by === 'device' ? 'asc' : 'desc' })} />
      {narrow ? <DirectionButton value={value} onChange={set} /> : <Select name="Session sort direction" value={value.direction} choices={directions(value.by)} onChange={(direction) => set({ ...value, direction })} />}
    </>
  )),
  simple(settings, change, 'projectSort', 'Project sort', (value, set) => (
    <Select
      name="Project sort"
      value={value}
      disabled={settings.grouping !== 'project'}
      choices={[['name', 'Name, A to Z'], ['activity', 'Last activity'], ['drag', 'Your own drag order']]}
      onChange={set}
    />
  ), settings.grouping === 'project' ? undefined : 'Works only when Grouping is By Project.'),
  ...flairRows(settings, change, devices),
  ...(devices || !isDefault('sessionDevices', settings.sessionDevices)
    ? [
        simple(settings, change, 'sessionDevices', 'Sessions of', (value, set) => (
          <Select name="Sessions of" value={value} choices={[['all', 'All Devices'], ['this', 'This Device']]} onChange={set} />
        )),
      ]
    : []),
  simple(settings, change, 'sessionsPerProject', 'Sessions per Project', (value, set) => (
    <Select name="Sessions per Project" value={value} choices={[...Array.from({ length: 50 }, (_, index): [number, string] => [index + 1, String(index + 1)]), ['all', 'All']]} onChange={set} />
  )),
  simple(settings, change, 'showArchived', 'Show archived', (value, set) => <Switch name="Show archived" on={value} onChange={set} />),
  { ...simple(settings, change, 'filterMode', 'Filter mode', (value, set) => (
    <Select name="Filter mode" value={value} choices={[['both', 'Projects and Sessions'], ['projects', 'Only Projects'], ['sessions', 'Only Sessions']]} onChange={set} />
  )), part: filterPart },
  { ...simple(settings, change, 'filterActive', 'Only active Sessions', (value, set) => <Switch name="Only active Sessions" on={value} onChange={set} />), part: filterPart },
  { ...simple(settings, change, 'filterUnread', 'Only unread Sessions', (value, set) => <Switch name="Only unread Sessions" on={value} onChange={set} />), part: filterPart },
];

const sidebarPart = (part?: string) => (settings: PageSettings, change: Change): Row[] => sidebarRows(settings, change, true).filter((row) => row.part === part);

const videoShows = (settings: PageSettings): boolean => settings.thinkingVideo !== 'off' || agentsVideoOn(settings);

const noVideo = 'Has no effect while both videos are off.';

const globalChoices = [
  { value: claudeCodeChoice, name: 'Claude Code setting' },
  { value: lastUsedChoice, name: 'Last used' },
];

const defaultRow = (settings: PageSettings, change: Change, general: GeneralFacts, key: 'defaultModel' | 'defaultEffort' | 'defaultPermissionMode', which: DefaultKey, name: string): Row =>
  simple(settings, change, key, name, (value, set) => <DefaultChoice label={name} which={which} value={value} specials={globalChoices} models={general.models ?? noModels} onPick={(next) => set(next as typeof value)} />);

const videoPreview = (clip: 'thinking' | 'agents'): ReactNode => (
  <span data-testid={`${clip}-video-preview`} className="relative block h-[100px] w-[240px] max-w-full overflow-hidden rounded-[3px] border border-line">
    <ThinkingVideo block {...(clip === 'agents' ? { clip } : {})} />
  </span>
);

const nextStart = 'A Session that runs gets the change at its next start.';

const sections: Section[] = [
  {
    id: 'general',
    name: 'General',
    line: 'Start, zoom, shell, and Rider',
    phoneLine: 'List sorts and the shell of a Terminal',
    icon: 'gear',
    group: 'top',
    parts: [
      { id: 'general', name: null, rows: generalRows },
      { id: 'terminal', name: 'Programs', rows: programRows },
    ],
  },
  {
    id: 'visuals',
    name: 'Visuals',
    line: 'Tabs, animations, background, and videos',
    phoneLine: 'Animations and videos',
    icon: 'picture',
    group: 'look',
    parts: [
      {
        id: 'visuals',
        name: 'Window',
        rows: (settings, change) => [
          { ...simple(settings, change, 'tabDesign', 'Tab design', () => null), below: <TabDesignGallery value={settings.tabDesign} onChange={(design) => change('tabDesign', design)} />, desk: true },
          { ...simple(settings, change, 'mergeTopBar', 'Merge the top bar into the Tab row', (value, set) => <Switch name="Merge the top bar into the Tab row" on={value} onChange={set} />, 'Saves a row while the window is split.'), desk: true },
          {
            name: 'Scroll bars',
            desk: true,
            changed: !isDefault('scrollBars', settings.scrollBars) || barColumns(settings.railTree ?? null).some((path) => barAt(settings.railTree ?? null, path) !== standardBar),
            reset: () => {
              change('scrollBars', undefined);
              if (settings.railTree !== undefined) change('railTree', barColumns(settings.railTree).reduce<RailNode>((tree, path) => setBar(tree, path, standardBar) ?? tree, settings.railTree));
            },
            note: 'A right-click on a scroll bar has the same choices.',
            control: <AllScrollBars />,
            below: (
              <More label="Each part of the window">
                <ScrollBarRows />
              </More>
            ),
          },
        ],
      },
      {
        id: 'animations',
        name: 'Animations',
        rows: (settings, change) => [
          { ...simple(settings, change, 'spinnerAnimation', 'Spinner animation', () => null, 'Shows while a part of the app loads or works.'), below: <LookGallery name="Spinner animation" looks={liveLooks} value={settings.spinnerAnimation} kind="spinner" onChange={(look) => change('spinnerAnimation', look)} /> },
          { ...simple(settings, change, 'runningDotAnimation', 'Running dot animation', () => null, 'Marks a Session that works, in the Sidebar and on its Tab.'), below: <LookGallery name="Running dot animation" looks={dotLooks} value={settings.runningDotAnimation} kind="dot" onChange={(look) => change('runningDotAnimation', look)} /> },
          { ...simple(settings, change, 'taskbarAnimation', 'Taskbar animation', () => null, 'The icon of the Harness in the taskbar while a Session works.'), below: <LookGallery name="Taskbar animation" looks={taskbarLooks} value={settings.taskbarAnimation} kind="taskbar" onChange={(look) => change('taskbarAnimation', look)} />, desk: true },
        ],
      },
      {
        id: 'background',
        name: 'Background',
        rows: (settings, change) => [
          { ...simple(settings, change, 'glyphWater', 'Background animation', (value, set) => <Switch name="Background animation" on={value} onChange={set} />, 'Moving code characters behind the New Session page and while a Session opens.'), desk: true },
          {
            ...simple(settings, change, 'glyphWaterLook', 'Background animation look', (value, set) => <Select name="Background animation look" value={value} choices={waterLooks.map((look): [WaterLook, string] => [look, waterNames[look]])} onChange={set} />, settings.glyphWater ? `${waterHints[settings.glyphWaterLook]}.` : 'Shows only when the Background animation is on.'),
            below: (
              <span data-testid="water-preview" className={`relative block h-[200px] w-full overflow-hidden rounded-[3px] border border-line ${settings.glyphWater ? '' : 'opacity-40'}`}>
                <GlyphWater look={settings.glyphWaterLook} still={!settings.glyphWater} />
              </span>
            ),
            desk: true,
          },
        ],
      },
      {
        id: 'videos',
        name: 'Videos in the chat',
        rows: (settings, change) => [
          {
            ...simple(settings, change, 'thinkingVideo', 'Thinking video', (value, set) => <Select name="Thinking video" value={value} choices={[['off', 'Off'], ['background', 'Behind the chat'], ['block', 'Above the Activity line']]} onChange={set} />, 'Plays while Claude works.'),
            ...(settings.thinkingVideo === 'off' ? {} : { below: videoPreview('thinking') }),
          },
          {
            name: 'Agents running video',
            words: 'subagents motion performance',
            changed: settings.agentsVideo !== undefined,
            reset: () => change('agentsVideo', undefined),
            control: <Switch name="Agents running video" on={agentsVideoOn(settings)} onChange={(on) => change('agentsVideo', on)} />,
            note: 'Plays in place of the Thinking video while subagents run.',
            ...(agentsVideoOn(settings) ? { below: videoPreview('agents') } : {}),
          },
          simple(settings, change, 'thinkingVideoFit', 'Thinking video fit', (value, set) => (
            <Select name="Thinking video fit" value={value} choices={[['fill', 'Fill the area'], ['fit', 'Show the whole clip'], ['width', 'Match the width'], ['height', 'Match the height']]} onChange={set} />
          ), videoShows(settings) ? undefined : noVideo),
          simple(settings, change, 'thinkingVideoBacking', 'Thinking video backing', (value, set) => (
            <>
              <Range slow label="Thinking video backing" min={0} max={100} step={5} value={value} onChange={set} className="w-[200px]" />
              <span data-testid="thinking-video-backing" className="w-10 text-right font-mono text-sm text-muted">{value}%</span>
            </>
          ), videoShows(settings) ? 'How dark the ground behind the text is.' : noVideo),
          simple(settings, change, 'thinkingVideoBackingShape', 'Thinking video backing shape', (value, set) => (
            <Select name="Thinking video backing shape" value={value} choices={[['box', 'Box behind each reply'], ['halo', 'Halo around the letters']]} onChange={set} />
          ), videoShows(settings) ? undefined : noVideo),
        ],
      },
    ],
  },
  { id: 'colors', name: 'Colors', line: 'Your own color scheme', icon: 'palette', group: 'look', parts: [{ id: 'colors', name: null, rows: colorRows }] },
  {
    id: 'chat',
    name: 'Chat',
    line: 'Text, code, pictures, and what Claude gets',
    icon: 'message',
    group: 'work',
    parts: [
      {
        id: 'chat',
        name: 'Text',
        rows: (settings, change) => [
          simple(settings, change, 'defaultTranscriptView', 'Default Transcript view', (value, set) => (
            <Select name="Default Transcript view" value={value} choices={[['normal', 'Normal'], ['thinking', 'Thinking'], ['verbose', 'Verbose']]} onChange={set} />
          ), 'How much of the work of Claude a chat shows.'),
          { ...simple(settings, change, 'proseWidth', 'Prose width', (value, set) => <Select name="Prose width" value={value} choices={[['text', 'About 100 letters'], ['full', 'Full']]} onChange={set} />), desk: true },
          { ...simple(settings, change, 'chatWrap', 'Wrap text in a narrow chat', (value, set) => <Switch name="Wrap text in a narrow chat" on={value} onChange={set} />, 'When it is off, a chat narrower than 800 px scrolls sideways.'), desk: true },
          simple(settings, change, 'spellCheck', 'Spell check', (value, set) => <Switch name="Spell check" on={value} onChange={set} />, 'US English only.'),
        ],
      },
      {
        id: 'code',
        name: 'Code',
        rows: (settings, change) => [
          simple(settings, change, 'snippetWrap', 'Wrap long lines in snippets', (value, set) => <Switch name="Wrap long lines in snippets" on={value} onChange={set} />),
          simple(settings, change, 'snippetLineNumbers', 'Line numbers in snippets', (value, set) => <Switch name="Line numbers in snippets" on={value} onChange={set} />),
        ],
      },
      {
        id: 'pictures',
        name: 'Pictures',
        rows: (settings, change) => [
          { ...simple(settings, change, 'imagePreviewHeight', 'Image preview height', (value, set) => (
            <Select name="Image preview height" value={value} choices={previewHeights.map((height): [PreviewHeight, string] => [height, `${height} px`])} onChange={set} />
          )), words: 'picture' },
          { ...simple(settings, change, 'pathPreviews', 'Previews of picture paths', (value, set) => (
            <Switch name="Previews of picture paths" on={value} onChange={set} />
          ), 'Shows the picture of a path in a Prompt. Claude gets only the path.'), words: 'image' },
          { ...simple(settings, change, 'pictureZoomSpeed', 'Picture zoom speed', (value, set) => (
            <Select name="Picture zoom speed" value={value} choices={pictureZoomSpeeds.map((speed): [PictureZoomSpeed, string] => [speed, `${pictureZoomNames[speed]}, ${speed}%`])} onChange={set} />
          ), 'One step of the wheel with Ctrl on an open picture.'), words: 'image', desk: true },
        ],
      },
      {
        id: 'claude',
        name: 'What Claude gets',
        rows: (settings, change) => [
          {
            ...simple(settings, change, 'fileLinkPrompt', 'Tell Claude how to name a file', (value, set) => <Switch name="Tell Claude how to name a file" on={value} onChange={set} />, 'Files that Claude names become links.'),
            below: (
              <More label="What it adds">
                <p>These lines go into the system prompt of each new and each resumed Session. {nextStart} A Session that has Turns can keep its old system prompt until its next compaction.</p>
                <p className="italic">{fileLinkPrompt}</p>
              </More>
            ),
          },
          {
            ...simple(settings, change, 'harnessCommands', 'Harness commands for Claude', (value, set) => <Switch name="Harness commands for Claude" on={value} onChange={set} />, 'Claude can start and find Sessions, and keep long work going.'),
            below: (
              <More label="What it adds">
                <p>Commands: /harness:new-session, /harness:find-session, /harness:overseer, /harness:harness-overseer, /harness:crew, and /harness:budget.</p>
                <p>Tools: new_session, find_sessions, keep_warm, keep_going, move_session, and budget.</p>
                <p>Each new and each resumed Session gets them. {nextStart}</p>
              </More>
            ),
          },
        ],
      },
      {
        id: 'activity',
        name: 'Activity line',
        rows: (settings, change) => [
          { ...simple(settings, change, 'activityPhrases', 'Activity phrases', () => null, 'One phrase per line. The chat shows one while Claude works.'), below: <PhraseList value={settings.activityPhrases} onChange={(value) => change('activityPhrases', value)} /> },
        ],
      },
    ],
  },
  {
    id: 'new-session',
    name: 'New Session',
    line: 'Model, effort, permission mode, and names',
    icon: 'plus',
    group: 'work',
    parts: [
      {
        id: 'new-session',
        name: 'Defaults',
        rows: (settings, change, general) => [
          defaultRow(settings, change, general, 'defaultModel', 'model', 'Default model'),
          defaultRow(settings, change, general, 'defaultEffort', 'effort', 'Default effort'),
          defaultRow(settings, change, general, 'defaultPermissionMode', 'permissionMode', 'Default permission mode'),
          simple(settings, change, 'autoCompactWindow', 'Auto-compact window', (value, set) => <CompactWindowChoice value={value} onChange={set} />, 'Claude sums up a long Session near this size. Auto lets Claude Code pick: near 400k on most 1M models. A Session can have its own size.'),
          ...(isDefault('newSessionDevicesOff', settings.newSessionDevicesOff)
            ? []
            : [
                simple(settings, change, 'newSessionDevicesOff', 'Devices of the New Session lists', () => (
                  <button type="button" className="btn btn-secondary" onClick={() => change('newSessionDevicesOff', undefined)}>
                    Show all Devices
                  </button>
                ), `The New Session form hides the Projects of ${settings.newSessionDevicesOff.length === 1 ? '1 Device' : `${settings.newSessionDevicesOff.length} Devices`}. The Device icons on the form change it.`),
              ]),
        ],
      },
      {
        id: 'subagents',
        name: 'Subagents',
        rows: (settings, change) => [
          simple(settings, change, 'subagentLimit', 'Subagent limit', (value, set) => <SubagentLimit value={value} onChange={set} />, `How many subagents one Session runs at once. With no value, the limit of Claude Code counts, ${engineSubagentLimit} now. ${nextStart}`),
        ],
      },
      {
        id: 'session-names',
        name: 'Session names',
        rows: (settings, change) => [
          simple(settings, change, 'sessionNames', 'Name a Session that has no name', (value, set) => <Switch name="Name a Session that has no name" on={value} onChange={set} />, 'A short Claude call reads the Session and makes the name.'),
          simple(settings, change, 'sessionNameModel', 'Model for Session names', (value, set) => (
            <Select name="Model for Session names" value={value} disabled={!settings.sessionNames} choices={[['haiku', 'Haiku'], ['sonnet', 'Sonnet'], ['opus', 'Opus']]} onChange={set} />
          ), settings.sessionNames ? undefined : 'Works only when the switch above is on.'),
        ],
      },
    ],
  },
  {
    id: 'prompt-templates',
    name: 'Prompt templates',
    words: 'snippets saved slash commands',
    line: 'Texts that / puts into the Prompt box',
    icon: 'copy',
    group: 'work',
    parts: [
      {
        id: 'prompt-templates',
        name: null,
        rows: (settings, change, general) => [
          { ...simple(settings, change, 'promptTemplates', 'Prompt templates', () => null, 'Type / and the name in the Prompt box, and the text takes its place. Nothing is sent until you send the Prompt.'), below: <PromptTemplates value={settings.promptTemplates} commands={general.commands ?? []} onChange={(value) => change('promptTemplates', value)} /> },
        ],
      },
    ],
  },
  {
    id: 'keep-going',
    name: 'Keep going, Keep warm',
    line: 'Work that goes on while you are away',
    icon: 'repeat',
    group: 'work',
    parts: [
      {
        id: 'keep-going',
        name: 'Keep going',
        rows: (settings, change) => [
          simple(settings, change, 'keepGoingMinutes', 'Idle time before a keep-going Prompt', (value, set) => (
            <Select name="Idle time before a keep-going Prompt" value={value} choices={keepGoingMinuteChoices.map((minutes): [number, string] => [minutes, minutes === 1 ? '1 minute' : `${minutes} minutes`])} onChange={set} />
          ), 'For a Session that has Keep going on.'),
          { ...simple(settings, change, 'keepGoingPrompt', 'Keep-going Prompt', () => null), below: <KeepGoingPrompt value={settings.keepGoingPrompt} onChange={(next) => change('keepGoingPrompt', next)} /> },
        ],
      },
      {
        id: 'keep-warm',
        name: 'Keep warm',
        rows: (settings, change) => [
          simple(settings, change, 'keepWarmHours', 'How long Keep warm lasts', (value, set) => (
            <Select name="How long Keep warm lasts" value={value} choices={keepWarmHourChoices.map((hours): [number, string] => [hours, hours === 1 ? '1 hour' : `${hours} hours`])} onChange={set} />
          )),
          simple(settings, change, 'keepWarmMinutes', 'Time between two Keep warm pings', (value, set) => (
            <Select name="Time between two Keep warm pings" value={value} choices={keepWarmMinuteChoices.map((minutes): [number, string] => [minutes, `${minutes} minutes`])} onChange={set} />
          ), 'The cache lasts 1 hour, so 55 minutes leaves a safe margin.'),
        ],
      },
    ],
  },
  { id: 'admin-mode', name: 'Admin mode', words: 'administrator uac elevated rights', line: 'Commands with administrator rights', icon: 'shield', group: 'work', parts: [{ id: 'admin-mode', name: null, names: ['Sessions with Admin mode', 'Log of the commands'] }] },
  {
    id: 'sidebar',
    name: 'Sidebar',
    phoneName: 'Session list',
    words: 'sidebar session list',
    line: 'Sort, group, and filter the Sessions',
    icon: 'sidebar',
    group: 'panels',
    parts: [
      { id: 'sidebar', name: 'List', rows: sidebarPart() },
      { id: 'flairs', name: 'On each Session row', rows: sidebarPart(flairPart) },
      { id: 'sidebar-filter', name: 'Filter', rows: sidebarPart(filterPart) },
    ],
  },
  {
    id: 'status-rail',
    name: 'Status line and rail',
    line: 'The Modules around the chat',
    icon: 'panelBottom',
    group: 'panels',
    parts: [
      {
        id: 'status-rail',
        name: 'Layout',
        rows: (settings, change) => [
          simple(settings, change, 'statusLine', 'Status line layout', () => null, 'Drag a Module in the status line to move it. Right-click one to add or remove it.'),
          simple(settings, change, 'statusLineRows', 'Rows of the status line', (value, set) => (
            <Select name="Rows of the status line" value={value} choices={Array.from({ length: statusRowLimit }, (_, index): [number, string] => [index + 1, index === 0 ? '1 row' : `${index + 1} rows`])} onChange={set} />
          ), 'With fewer rows, the Modules of a removed row move to the nearest free slots.'),
          simple(settings, change, 'moduleOptions', 'Module options', () => null, 'Right-click a Module of the status line.'),
          simple(settings, change, 'moduleSizes', 'Module sizes', () => null, 'Right-click a Module of the status line and pick a size.'),
          {
            name: 'Rail layout',
            words: 'right panel modules arrange',
            changed: !isDefault('railLayout', settings.railLayout) || settings.railTree !== undefined,
            reset: () => {
              change('railTree', undefined);
              change('railLayout', undefined);
            },
            note: 'Drag the title of a Module in the rail to move it.',
          },
        ],
      },
    ],
  },
  {
    id: 'search',
    name: 'Search',
    line: 'The search index and Ask an agent',
    icon: 'search',
    group: 'pages',
    parts: [
      { id: 'search', name: null, rows: (_settings, _change, general) => [{ name: 'Search index', words: 'Rebuild index', changed: false, note: 'Reads all Sessions again. Use it when a search misses something.', control: <RebuildIndex onRebuild={general.onRebuildIndex} /> }] },
      { id: 'agent-search', name: 'Ask an agent', rows: (settings, change, general) => agentSearchRows(settings, change, general.models ?? noModels) },
    ],
  },
  { id: 'devices', name: 'Devices', words: 'phone laptop pc tailscale network pair remote', line: 'Your other PCs and your phone', icon: 'phone', group: 'app', parts: [{ id: 'devices', name: null, names: deviceSettingNames, words: deviceSettingWords }] },
  { id: 'windows', name: 'Windows', line: 'Saved windows with their Tabs', icon: 'tab', group: 'app', parts: [{ id: 'windows', name: null, names: ['Window presets', 'Window shortcuts'] }] },
  { id: 'keys', name: 'Keys', line: 'Each key and each mouse action', icon: 'keyboard', group: 'app', parts: [{ id: 'keys', name: null, names: ['Key map', 'Keyboard shortcuts', 'Hotkeys', 'Key bindings'] }] },
  { id: 'extensions', name: 'Extensions', words: 'plugins add-ons', line: 'Turn parts of the app on and off', icon: 'plug', group: 'app', parts: [{ id: 'extensions', name: null }] },
  {
    id: 'updates',
    name: 'Updates',
    line: 'This version, new versions, and earlier builds',
    icon: 'update',
    group: 'app',
    parts: [
      { id: 'updates', name: null, names: ['Check for updates', 'Check at startup', 'Update now', 'Version', 'Show the screen facts'], words: { Version: "changelog release notes what's whats new" } },
      { id: 'builds', name: 'Builds', names: ['Builds', 'Roll back', 'Last apply'] },
    ],
  },
  { id: 'engine', name: 'Claude Code', line: 'Your account and the version', icon: 'bot', group: 'app', parts: [{ id: 'engine', name: null, names: ['Account', 'Sign in', 'Sign out', 'Claude Code version', 'Shell of ! commands', '/config'], words: { Account: 'api key email plan subscription', 'Sign in': 'log login', 'Sign out': 'log logout' } }] },
];

function agentSearchRows(settings: PageSettings, change: Change, models: ModelList): Row[] {
  const value = settings.agentSearch;
  const base = defaultSettings.agentSearch;
  const set = (next: Partial<PageSettings['agentSearch']>, reset = false): void => {
    const merged = { ...value, ...next };
    change('agentSearch', reset && isDefault('agentSearch', merged) ? undefined : merged);
  };
  const modelChoices = [...new Set(['haiku', 'sonnet', 'opus', value.model])].map((model): [string, string] => [model, modelName(model, models)]);
  return [
    { name: 'Agent search model', changed: value.model !== base.model, reset: () => set({ model: base.model }, true), control: <Select name="Agent search model" value={value.model} choices={modelChoices} onChange={(model) => set({ model })} /> },
    { name: 'Agent search effort', changed: value.effort !== base.effort, reset: () => set({ effort: base.effort }, true), control: <Select name="Agent search effort" value={value.effort} choices={effortLevels.map((effort): [(typeof effortLevels)[number], string] => [effort, effort])} onChange={(effort) => set({ effort })} /> },
  ];
}

function RebuildIndex({ onRebuild }: { onRebuild: (() => void) | undefined }) {
  const [asked, setAsked] = useState(false);
  return (
    <>
      {asked && <span role="status" className="text-sm text-muted">The index rebuilds. The Search page shows its progress.</span>}
      <button
        type="button"
        className="btn btn-secondary"
        onClick={() => {
          setAsked(true);
          onRebuild?.();
        }}
      >
        Rebuild index
      </button>
    </>
  );
}

const adminCan = [
  'Run a command with administrator rights. Windows asks you one time, when you turn the mode on.',
  'Press the buttons of dialogs on the screen, also while you are away. The Harness tells it to press only its own.',
  'You can turn it on from another PC of yours, when this PC shares Terminal with that PC. Windows still asks on the screen of this PC, and only a person here can answer.',
  'An agent on another PC of yours can run such commands here too. For that, Admin mode must be on in its Session and in a Session here. This PC must also share Agents and Terminal with that PC.',
];

const adminCannot = [
  'It cannot answer the question of Windows itself, a password, a sign-in, or a payment.',
  'It does not change the settings of Windows.',
  'A phone cannot turn it on, but it can turn it off. A Prompt that another Device sends to this Session can use it.',
  'Another Session can prompt this one only with Admin mode on too.',
];

const adminEnds = [
  'The rights end when you turn the mode off in the last Session, when the PC restarts, and when the Harness is off for more than 10 minutes.',
  'A restart of the Harness keeps them, also an update. A command that runs then goes on.',
  'A program that a command left running keeps its rights until it ends.',
  'A Fork does not get the mode. A new Session gets it only from the shield of its own form.',
];

function AdminMode({ harnessCommands, general }: { harnessCommands: boolean; general: GeneralFacts }) {
  const list = (lines: readonly string[]): ReactNode => (
    <ul className="flex list-disc flex-col gap-1 pl-4">
      {lines.map((line) => (
        <li key={line}>{line}</li>
      ))}
    </ul>
  );
  return (
    <>
      <div className="flex max-w-[36rem] flex-col gap-1.5 pb-2 pl-3.5 text-muted">
        <p>The agent of one Session can run commands as administrator. The shield button at the Prompt box turns it on.</p>
        <p>While it is on, each program that you run can try to use it too.</p>
        {!harnessCommands && <p className="text-acc2">Turn on Chat › Harness commands for Claude first. It is off now.</p>}
      </div>
      <SettingRow name="Sessions with Admin mode" below={general.adminSessions} />
      <SettingRow name="Log of the commands" note="It names each command, also the commands of an agent on another PC.">
        {general.adminLog}
      </SettingRow>
      <div className="flex flex-col gap-1 pt-3 pl-3.5">
        <More label="What it can do">{list(adminCan)}</More>
        <More label="What it cannot do">{list(adminCannot)}</More>
        <More label="When it ends">{list(adminEnds)}</More>
      </div>
    </>
  );
}

function accountText(account: AccountStatus): string {
  if (account.signedIn === null) return `Not known: ${account.error ?? 'Claude Code gave no answer.'}`;
  if (!account.signedIn) return 'Not signed in';
  return ['Signed in', account.email, account.organization, account.plan].filter((part) => part !== null).join(' · ');
}

function Engine({ facts, account, accountRound, onAccountRead, onDialog }: { facts: EngineFacts | null; account: AccountStatus | null; accountRound: number; onAccountRead(): void; onDialog(kind: DialogKind): void }) {
  useEffect(onAccountRead, [accountRound]);
  const signs = mayRun({ type: 'dialog-run', kind: 'login', sessionId: null });
  const rows: Array<[string, string]> = [
    ['Claude Code version', facts?.version ?? 'Not known'],
    ['Default model', facts?.model ?? 'Claude Code default'],
    ['Default effort', facts?.effort ?? 'Claude Code default'],
    ['Default permission mode', facts?.permissionMode ?? 'Claude Code default'],
    ['Shell of ! commands', facts?.defaultShell ?? 'Claude Code default'],
  ];
  return (
    <>
      <table aria-label="Claude Code" className="setting-table">
        <tbody>
          <tr aria-label="Account">
            <th>Account</th>
            <td>
              {account === null ? <Wait text="Checking the account…" className="justify-end" /> : <span className={account.signedIn === false ? 'text-red' : ''}>{accountText(account)}</span>}
              <span className="cell-tools flex flex-wrap items-center justify-end gap-2 pt-1.5">
                <button type="button" className="btn btn-plain h-7 text-muted" onClick={onAccountRead}>
                  Check again
                </button>
                {signs && (
                  <button type="button" className="btn btn-secondary h-7" onClick={() => onDialog('login')}>
                    {account?.signedIn === true ? 'Sign in again' : 'Sign in'}
                  </button>
                )}
                {signs && (
                  <button type="button" className="btn btn-secondary h-7" onClick={() => onDialog('logout')}>
                    Sign out
                  </button>
                )}
              </span>
              {!signs && <span className="block text-sm text-muted">You can sign in and out only on {homeName() ?? 'the PC'} itself.</span>}
            </td>
          </tr>
          {rows.map(([name, text]) => (
            <tr key={name} aria-label={name}>
              <th>{name}</th>
              <td>{text}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2 pt-3 pl-3.5">
        <p className="min-w-0 flex-[1_1_16rem] text-sm text-muted">These values come from Claude Code. Its /config command changes them.</p>
        <button type="button" aria-label="Claude Code /config" className="btn btn-secondary h-7" onClick={() => onDialog('config')}>
          Open /config
        </button>
      </div>
    </>
  );
}

function PageRow({ row }: { row: Row }) {
  const picked = use(PickedSettings);
  const changed = picked !== null && row.setting !== undefined ? picked.includes(row.setting) : row.changed;
  const locked = row.setting !== undefined && !maySet(row.setting);
  const reset = row.reset === undefined || locked ? {} : { onReset: row.reset };
  const note = !locked ? row.note : (
    <>
      {row.note} You can change this only on {homeName() ?? 'the PC'} itself.
    </>
  );
  return (
    <SettingRow name={row.name} {...(row.setting === undefined ? {} : { setting: row.setting })} changed={changed} note={note} below={row.below} locked={locked} {...reset}>
      {row.control}
    </SettingRow>
  );
}

const terminalText = (rule: TerminalRule | undefined): string => (rule === undefined ? '' : rule === 'kept' ? 'The same' : rule === 'program' ? 'Goes to the program' : rule.title);

const keyColumns = ['key', 'action', 'terminal'];

type KeyTableView = { name: string; head: string[]; rows: string[][] };

function keyTables(rows: readonly KeyRow[], filter: string): KeyTableView[] {
  const places = [...new Set(mouseRows.map((row) => row.place))];
  return [
    ...contexts.map((context) => {
      const whole = context === 'Whole window';
      return {
        name: context,
        head: whole ? ['Key', 'Action', 'In a Terminal'] : ['Key', 'Action'],
        rows: rows.filter((row) => row.context === context && row.action !== 'palette').map((row) => [`${row.keysText ?? row.keys.join(' or ')}${row.alone === true ? ' (a window with only this page)' : ''}`, row.title, ...(whole ? [row.keys.length === 0 ? '' : terminalText(row.terminal)] : [])]),
      };
    }),
    ...places.map((place) => ({ name: `Mouse: ${place}`, head: ['Click', 'Action'], rows: mouseRows.filter((row) => row.place === place).map((row) => [row.click, row.action]) })),
  ].flatMap((table) => {
    const found = table.rows.filter((row) => matchesFilter(`${row[0] ?? ''} ${row[1] ?? ''}`, filter));
    return found.length === 0 ? [] : [{ ...table, rows: found }];
  });
}

function KeyTable({ name, head, rows }: KeyTableView) {
  const sorted = sortRows(rows, useListSort('settings.keys'), Object.fromEntries(keyColumns.map((id, column) => [id, (row: string[]) => row[column] || null])));
  return (
    <table aria-label={name} className="w-full table-fixed text-left">
      <caption className="pb-1.5 text-left font-semibold">{name}</caption>
      <thead className="text-muted">
        <tr>
          {head.map((cell, column) => (
            <SortHeader key={cell} list="settings.keys" column={keyColumns[column] ?? cell} className={`font-normal ${column === 0 ? 'w-[34%]' : column === 2 ? 'w-[22%]' : ''}`}>
              {cell}
            </SortHeader>
          ))}
        </tr>
      </thead>
      <tbody>
        {sorted.map((row, index) => (
          <tr key={index} className="border-t border-line">
            {row.map((cell, column) => (
              <td key={column} className={`py-1 pr-4 align-top ${column === 0 ? '' : 'text-muted'}`}>
                {column === 0 && cell === '' ? <span className="text-faint">No key, only in a menu</span> : cell}
              </td>
            ))}
          </tr>
        ))}
      </tbody>
    </table>
  );
}

function Keys({ rows }: { rows: readonly KeyRow[] }) {
  const outer = use(SettingsFilter);
  const [own, setOwn] = useState('');
  const tables = keyTables(rows, outer === '' ? own.trim() : outer);
  return (
    <div className="flex flex-col gap-6 pl-3.5">
      {outer === '' && (
        <div className="flex flex-col gap-2">
          <label className="chip find-chip w-72 max-w-full">
            <Icon name="search" className="size-3 flex-none text-faint" />
            <input type="search" aria-label="Filter keys" placeholder="Filter keys, such as ctrl+t or fork" value={own} data-keeps-esc={own === '' ? undefined : true} onChange={(event) => setOwn(event.target.value)} onKeyDown={(event) => event.key === 'Escape' && setOwn('')} />
          </label>
          <p className="setting-note">The last column says what a key does while the focus is in a Terminal. You cannot change the keys.</p>
        </div>
      )}
      {tables.length === 0 && <p className="text-muted">No key matches the filter.</p>}
      {tables.map((table) => (
        <KeyTable key={table.name} {...table} />
      ))}
    </div>
  );
}

const markOf = (build: BuildsView['builds'][number]): string => [build.current && 'Current', build.lastGood && !build.current && 'Last good'].filter(Boolean).join(', ');

const buildColumns: Array<[string, string, 'asc' | 'desc', (build: BuildsView['builds'][number]) => SortValue]> = [
  ['build', 'Build', 'desc', (build) => build.number],
  ['branch', 'Branch', 'asc', (build) => build.branch],
  ['commit', 'Commit', 'asc', (build) => build.commit],
  ['time', 'Time', 'desc', (build) => Date.parse(build.time)],
  ['state', 'State', 'asc', (build) => (build.state === 'failed' ? 'Failed' : 'Good')],
  ['mark', 'Mark', 'asc', (build) => markOf(build) || null],
];

export const stepNames: Record<UpdateStep, string> = { fetch: 'download', packages: 'packages', build: 'build', switch: 'switch' };

type VersionView = { commit: string; date: string; number?: string | undefined };

const commitText = (version: VersionView): string => `${version.commit.slice(0, 7)} from ${day(version.date)}`;

export const versionText = (version: VersionView): string => (version.number === undefined ? commitText(version) : `Harness ${version.number} (${commitText(version)})`);

export const newerText = (newer: VersionView, running: VersionView | null | undefined): string =>
  newer.number === undefined ? commitText(newer) : `Harness ${running?.number !== undefined && running.number !== newer.number ? `${running.number} → ` : ''}${newer.number} (${commitText(newer)})`;

export function WhatsNew({ update }: { update: UpdateState | undefined }) {
  const notes = update?.channel?.notes;
  return notes === undefined ? null : (
    <a href={notes} target="_blank" rel="noreferrer" data-testid="whats-new" className="text-acc2 hover:underline">
      What's new
    </a>
  );
}

export const sourceText = (channel: UpdateChannel): string => `the ${channel.branch} branch of ${channel.remote.replace(/^(?:https?:\/\/(?:www\.)?github\.com\/|git@github\.com:)/i, '').replace(/\.git$/i, '')}`;

export const commitsText = (channel: UpdateChannel): string | null => (channel.branch === 'release' ? null : `This copy follows the branch ${channel.branch}, not the releases. An update brings its newest commits.`);

export const updateNowText = 'The update takes some minutes, and your Sessions keep working. Then the window reloads or restarts. An update that restarts all parts waits until no Session is busy.';

export function runningVersion({ builds, update }: BuildsView): string {
  const current = builds.find((build) => build.current);
  if (current === undefined) return update?.version != null ? versionText(update.version) : 'unknown';
  const number = current.version ?? (update?.version?.commit === current.commit ? update.version.number : undefined);
  return `${number ?? current.commit.slice(0, 7)}, build ${current.number}, from ${stamp(current.time)}`;
}

const updateCheckLabels: Record<UpdateCheckPeriod, string> = { day: 'Every 24 hours', week: 'Every week', month: 'Every month', never: 'Never' };

function Updates({ view, settings, change, waits, onUpdate, onCheck }: { view: BuildsView; settings: PageSettings; change: Change; waits: ReactNode; onUpdate(): void; onCheck(): void }) {
  const { running } = view;
  const update: UpdateState = view.update ?? { available: false, running: false, checkedAt: null, last: null };
  const version = runningVersion(view);
  const current = view.builds.find((build) => build.current);
  const tapVersion = useTaps(5, () => change('screenFacts', !settings.screenFacts));
  const checking = update.checking === true;
  const result = checking
    ? null
    : update.error != null
      ? `The check failed: ${update.error}`
      : update.available
        ? update.newer != null
          ? `A new version is ready: ${newerText(update.newer, update.version)}, with ${update.newer.count} ${update.newer.count === 1 ? 'change' : 'changes'}.`
          : 'A new version is ready.'
        : update.ahead === true
          ? `This version is newer than the ${update.channel?.branch ?? 'update'} branch.`
          : update.checkedAt === null
            ? null
            : 'You have the newest version.';
  return (
    <>
      <section aria-label="Version" className="version-card mb-2 ml-3.5 flex flex-col gap-2 rounded-[3px] border border-line bg-raised p-3">
        <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
          <div className="flex min-w-0 flex-[1_1_16rem] flex-col gap-0.5">
            <p data-testid="version-text" title={current === undefined ? undefined : `Commit ${current.commit.slice(0, 7)}${current.uncommitted ? ' and changes' : ''}, built ${fullTime(current.time)}`} onClick={tapVersion}>
              Version {version}.
            </p>
            {checking && <Wait text="Looking for a new version." delay={0} />}
            {result !== null && (
              <p className={update.error != null ? 'text-acc' : update.available ? 'text-acc2' : 'text-muted'}>
                {result}
                {update.available && (
                  <>
                    {' '}
                    <WhatsNew update={update} />
                  </>
                )}
              </p>
            )}
            <p className="text-sm text-muted">{update.checkedAt === null ? 'No check yet.' : `Last check: ${stamp(update.checkedAt)}.`}</p>
          </div>
          <div className="flex flex-wrap gap-2">
            <BusyButton busy={checking} busyText="Checking…" className="btn btn-secondary h-7" disabled={update.running} onClick={onCheck}>
              Check for updates
            </BusyButton>
            {(update.available || update.running) && (
              <BusyButton busy={update.running} busyText={update.step != null ? `Updating: ${stepNames[update.step]}…` : 'Updating…'} className="btn btn-primary h-7" disabled={!update.available || running !== null || checking} onClick={onUpdate}>
                Update now
              </BusyButton>
            )}
          </div>
        </div>
        {waits}
        {update.available && <p className="max-w-[36rem] text-sm text-muted">{updateNowText}</p>}
        <p className="text-sm text-muted">{update.channel != null ? `Updates come from ${sourceText(update.channel)}.` : 'Updates come from the git remote of the folder that the Harness was built from.'}</p>
        {update.channel != null && commitsText(update.channel) !== null && <p className="max-w-[36rem] text-sm text-muted">{commitsText(update.channel)}</p>}
        {update.last !== null && (
          <section aria-label="Last update" className="flex flex-col gap-1 text-sm">
            <p className="text-muted">
              Last update, {stamp(update.last.time)}
              {update.last.ok ? <>: <span>{update.last.text}</span></> : '. It failed:'}
            </p>
            {!update.last.ok && <pre className="max-h-48 overflow-auto rounded-[3px] border border-line2 p-2 leading-4 text-acc">{update.last.text}</pre>}
          </section>
        )}
      </section>
      <PageRow row={simple(settings, change, 'updateCheck', 'Check for updates', (value, set) => <Select name="Check for updates" value={value} choices={updateChecks.map((period): [UpdateCheckPeriod, string] => [period, updateCheckLabels[period]])} onChange={set} />)} />
      <PageRow row={simple(settings, change, 'updateCheckAtStart', 'Check at startup', (value, set) => <Switch name="Check at startup" on={value} onChange={set} />)} />
      <PageRow row={simple(settings, change, 'screenFacts', 'Show the screen facts', (value, set) => <Switch name="Show the screen facts" on={value} onChange={set} />, 'Shows the size, the zoom, and the layout of the window, for a fault report.')} />
    </>
  );
}

function Builds({ view, onApply, onRollBack }: { view: BuildsView; onApply(build: number): void; onRollBack(): void }) {
  const { builds, last, running } = view;
  const lastGood = builds.find((build) => build.lastGood && !build.current);
  const sorted = sortRows(builds, useListSort('settings.builds'), Object.fromEntries(buildColumns.map(([id, , , value]) => [id, value])));
  return (
    <div className="flex flex-col gap-3 pl-3.5">
      {running !== null && <Wait text={running === 'roll-back' ? 'Roll back runs.' : `Build ${running} is being applied.`} delay={0} className="text-acc" />}
      {last !== null && (
        <section aria-label="Last apply" className="flex flex-col gap-1">
          <p className="text-sm text-muted">Last apply, {stamp(last.time)}</p>
          <p>{last.ok ? `Build ${last.build} runs.` : `Build ${last.build} failed: ${last.error ?? 'no error text'} Build ${last.running} runs again.`}</p>
          {!last.ok && last.log !== '' && <pre className="max-h-48 overflow-auto rounded-[3px] border border-line2 p-2 text-sm leading-4 text-muted">{last.log}</pre>}
        </section>
      )}
      {lastGood !== undefined && (
        <BusyButton busy={running === 'roll-back'} busyText="Rolling back…" className="btn btn-secondary h-7 self-start" disabled={running !== null} onClick={onRollBack}>
          Roll back to build {lastGood.number}
        </BusyButton>
      )}
      <table aria-label="Builds" className="build-table w-full text-left">
        <thead className="text-muted">
          <tr>
            {buildColumns.map(([id, name, first]) => (
              <SortHeader key={id} list="settings.builds" column={id} first={first} className="pr-4 font-normal whitespace-nowrap">
                {name}
              </SortHeader>
            ))}
            <th className="font-normal" />
          </tr>
        </thead>
        <tbody>
          {sorted.map((build) => (
            <tr key={build.number} className="h-8 border-t border-line">
              <td className="pr-4">{build.number}</td>
              <td className="pr-4">{build.branch}</td>
              <td className="pr-4">{build.uncommitted ? `${build.commit.slice(0, 7)} + changes` : build.commit.slice(0, 7)}</td>
              <td className="pr-4 whitespace-nowrap" title={fullTime(build.time)}>
                {stamp(build.time)}
              </td>
              <td className={`pr-4 whitespace-nowrap ${build.state === 'failed' ? 'text-acc' : ''}`}>{build.state === 'failed' ? 'Failed' : 'Good'}</td>
              <td className="pr-4 whitespace-nowrap text-muted">{markOf(build)}</td>
              <td>
                {!build.current && (
                  <BusyButton aria-label={`Apply build ${build.number}`} busy={running === build.number} busyText="Applying…" className="btn btn-plain h-7" disabled={running !== null} onClick={() => onApply(build.number)}>
                    Apply
                  </BusyButton>
                )}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

type BuiltIn = { name: string; server: boolean; loaded: boolean; about?: ExtensionAbout };

type PageProps = {
  settings: PageSettings;
  rows: readonly KeyRow[];
  builds: BuildsView;
  extensionSections: Extensions['settingsSections'];
  section: string | null;
  onSection(section: string | null): void;
  find?: string;
  onFind?(text: string): void;
  onChange: Change;
  onApply(build: number): void;
  onRollBack(): void;
  onUpdate?(): void;
  onUpdateCheck?(): void;
  engine?: EngineFacts | null;
  account?: AccountStatus | null;
  accountRound?: number;
  onAccountRead?(): void;
  onDialog?(kind: DialogKind): void;
  general?: GeneralFacts;
  builtIn?: readonly BuiltIn[];
  onRestart?(parts: Array<'window' | 'server'>): void;
  onRebuildIndex?(): void;
  windows?: ReactNode;
  devices?: ReactNode;
  picked?: readonly string[];
  pairedPc?: boolean;
};

function ExtensionSwitches({ settings, builtIn, onChange, onRestart }: { settings: PageSettings; builtIn: readonly BuiltIn[]; onChange: Change; onRestart(parts: Array<'window' | 'server'>): void }) {
  const isOn = (name: string): boolean => settings.extensions[name] !== false;
  const waiting = builtIn.filter((extension) => isOn(extension.name) !== extension.loaded);
  const server = waiting.some((extension) => extension.server);
  const here = mayRun({ type: 'restart', parts: ['server'] });
  const phone = usePhone();
  const set = (name: string, on: boolean): void => {
    const rest = Object.fromEntries(Object.entries(settings.extensions).filter(([other]) => other !== name));
    const next = on ? rest : { ...rest, [name]: false };
    onChange('extensions', Object.keys(next).length === 0 ? undefined : next);
  };
  const titled = builtIn.map((extension) => ({ ...extension, title: extension.about?.title ?? extension.name })).sort((a, b) => compareTextLoose(a.title, b.title));
  return (
    <>
      <p className="pb-2 pl-3.5 text-sm text-muted">Each switch turns one part of the app off. Your Sessions lose nothing.</p>
      {titled.map((extension) => (
        <SettingRow key={extension.name} name={extension.title} setting="extensions" changed={!isOn(extension.name)} onReset={() => set(extension.name, true)} note={phone ? extension.about?.adds.replaceAll('the rail', 'the Session panel') : extension.about?.adds}>
          <Switch name={extension.title} on={isOn(extension.name)} onChange={(on) => set(extension.name, on)} />
        </SettingRow>
      ))}
      {waiting.length > 0 && (
        <div role="status" className="sticky bottom-[-32px] z-10 flex flex-wrap items-center gap-3 border-t border-line bg-raised px-3.5 py-2">
          <span>{!server ? 'Reload the window to apply the change.' : here ? 'The change needs a short restart. Your Sessions keep running.' : `The change needs a short restart. You can start it only in the Harness window on ${homeName() ?? 'the PC'}: Settings > Extensions.`}</span>
          {(here || !server) && (
            <button type="button" className="btn btn-secondary h-7" onClick={() => (here ? onRestart(server ? ['window', 'server'] : ['window']) : location.reload())}>
              {server ? 'Restart now' : 'Reload window'}
            </button>
          )}
        </div>
      )}
    </>
  );
}

const localSections: ReadonlySet<string> = new Set(['windows', 'updates', 'builds', 'admin-mode']);

const deskSections: ReadonlySet<string> = new Set(['status-rail', 'keys']);

const extensionIcons: Readonly<Record<string, IconName>> = { git: 'branch', stats: 'chart', inbox: 'speaker' };

const railPart = 'status-rail';

function sectionsWith(extensionSections: Extensions['settingsSections'], touch: boolean): Section[] {
  const parts = extensionSections.map((extension) => ({ group: extension.group ?? 'pages', part: { id: extension.id, name: extension.title, names: extension.names, extension } }));
  const panels = parts.filter((item) => item.group === 'panels').map((item) => item.part);
  const own = parts.filter((item) => item.group !== 'panels').map(({ group, part }): Section => ({ id: part.id, name: part.name, line: part.extension.line ?? '', ...(part.extension.phoneLine === undefined ? {} : { phoneLine: part.extension.phoneLine }), icon: extensionIcons[part.extension.extension] ?? 'plug', group, parts: [{ ...part, name: null }] }));
  const core = sections.map((section) => (section.id === railPart ? { ...section, parts: [...section.parts, ...panels] } : section));
  const all = [...core.filter((section) => section.group !== 'app'), ...own, ...core.filter((section) => section.group === 'app')]
    .map((section) => (remote === null ? section : { ...section, parts: section.parts.filter((part) => !localSections.has(part.id)) }))
    .filter((section) => section.parts.length > 0 && !(touch && deskSections.has(section.id)))
    .map((section) => (touch && section.phoneName !== undefined ? { ...section, name: section.phoneName } : section));
  return groups.flatMap(([group]) => all.filter((section) => section.group === group));
}

let lastSection: string | null = null;

type ShownPart = { part: Part; rows: Row[]; filter: string };

const otherWordsOf = (part: Part): OtherWords => part.extension?.words ?? part.words ?? {};

export function SettingsPage({ settings, rows: keyRows, builds, extensionSections, section, onSection, find = '', onFind = () => {}, onChange, onApply, onRollBack, onUpdate = () => {}, onUpdateCheck = () => {}, engine = null, account = null, accountRound = 0, onAccountRead = () => {}, onDialog = () => {}, general: generalFacts = noGeneral, builtIn = [], onRestart = () => {}, onRebuildIndex = () => {}, windows = null, devices = null, picked, pairedPc = false }: PageProps) {
  const general = { ...generalFacts, onRebuildIndex };
  const [filter, setFilter] = useState(find);
  const searchBox = useSearchBox();
  const phone = usePhone();
  const touch = useHandheld();
  const all = sectionsWith(extensionSections, touch);
  const sectionOf = (id: string | null): Section | undefined => (id === null ? undefined : all.find((item) => item.id === id || item.parts.some((part) => part.id === id)));
  const open = sectionOf(section) ?? (phone ? undefined : (sectionOf(lastSection) ?? all[0]));
  const query = filter.trim();
  const resets = useRef<Array<[PageKey, unknown]> | null>(null);
  const change: Change = (key, value) => {
    resets.current?.push([key, settings[key]]);
    onChange(key, value);
  };
  const undoable: Undoable = (run) => {
    const before: Array<[PageKey, unknown]> = [];
    resets.current = before;
    run();
    resets.current = null;
    return before.length === 0 ? null : () => before.forEach(([key, value]) => onChange(key, value));
  };
  const rowsOf = (part: Part): Row[] => (part.rows?.(settings, change, general) ?? []).filter((row) => !touch || row.desk !== true);
  const whole = (item: Section): ShownPart[] => item.parts.map((part) => ({ part, rows: rowsOf(part), filter: '' })).filter(({ part, rows }) => part.rows === undefined || rows.length > 0);
  function found(part: Part, typed: string, notes: boolean): ShownPart[] {
    const rows = rowsOf(part);
    const words = wordsLeft(part.name ?? '', typed);
    if (words === '') return [{ part, rows, filter: '' }];
    const some = rows.filter((row) => matchesFilter(`${row.name} ${row.words ?? ''} ${notes && typeof row.note === 'string' ? row.note : ''}`, words));
    if (some.length > 0) return [{ part, rows: some, filter: '' }];
    if (part.id === 'keys' && keyTables(keyRows, words).length > 0) return [{ part, rows: [], filter: words }];
    if (part.id === 'extensions' && builtIn.some((extension) => matchesFilter(extension.about?.title ?? extension.name, words))) return [{ part, rows: [], filter: words }];
    const fits = (name: string): boolean => matchesFilter(`${name} ${otherWordsOf(part)[name] ?? ''}`, words) && !(touch && part.extension?.deskNames?.includes(name) === true);
    return part.names?.some(fits) === true ? [{ part, rows: [], filter: part.extension === undefined && part.id !== 'devices' ? '' : words }] : [];
  }
  const search = (words: string, notes = false) =>
    all
      .map((item) => {
        const left = wordsLeft(`${item.name} ${item.words ?? ''}`, words);
        return { section: item, parts: left === '' ? whole(item) : item.parts.flatMap((part) => found(part, left, notes)) };
      })
      .filter((item) => item.parts.length > 0)
      .toSorted((one, two) => Number(matchesFilter(two.section.name, words)) - Number(matchesFilter(one.section.name, words)));
  const searches = [() => search(query), () => search(query.replace(/(\w{3})s\b/gi, '$1')), () => search(query, true)];
  const widened = (before: ReturnType<typeof search>, next: () => ReturnType<typeof search>): ReturnType<typeof search> => {
    if (before.some((item) => item.section.id !== 'keys')) return before;
    const more = next();
    return more.length > 0 ? more : before;
  };
  const shown = query === '' ? (open === undefined ? [] : [{ section: open, parts: whole(open) }]) : searches.reduce(widened, []);
  const listed = phone && open === undefined && query === '';
  const linked = useRef(true);
  if (open === undefined) linked.current = false;
  const body = useRef<HTMLDivElement>(null);
  const current = useRef<HTMLButtonElement>(null);
  useLayoutEffect(() => {
    if (body.current !== null) body.current.scrollTop = 0;
    current.current?.scrollIntoView?.({ block: 'nearest' });
  }, [open?.id, query]);
  useEffect(() => {
    if (open !== undefined) lastSection = open.id;
    if (section === null || body.current === null || body.current.scrollTop > 0) return;
    const at = open?.parts.findIndex((part) => part.id === section) ?? -1;
    if (at > 0) body.current.querySelector(`[data-settings-part="${section}"]`)?.scrollIntoView?.({ block: 'start' });
  }, [open?.id, section]);
  const step = (event: KeyboardEvent<HTMLElement>): void => {
    const buttons = [...event.currentTarget.querySelectorAll('button')];
    const at = buttons.findIndex((button) => button === document.activeElement);
    const moves: Record<string, number> = { ArrowUp: at - 1, ArrowDown: at + 1, Home: 0, End: buttons.length - 1 };
    const next = moves[event.key];
    const target = next === undefined ? undefined : buttons[next];
    if (next === undefined || event.ctrlKey || event.altKey || event.shiftKey) return;
    event.preventDefault();
    target?.focus();
    target?.click();
  };
  const go = (id: string): void => {
    setFilter('');
    onSection(id);
  };
  const look = (text: string): void => {
    setFilter(text);
    onFind(text);
  };
  const contentOf = ({ part, rows }: ShownPart): ReactNode => {
    if (part.extension !== undefined) return <ExtensionSection section={part.extension} />;
    if (part.id === 'engine') return <Engine facts={engine} account={account} accountRound={accountRound} onAccountRead={onAccountRead} onDialog={onDialog} />;
    if (part.id === 'windows') return windows;
    if (part.id === 'devices') return devices;
    if (part.id === 'keys') return <Keys rows={keyRows} />;
    if (part.id === 'extensions') return <ExtensionSwitches settings={settings} builtIn={builtIn} onChange={change} onRestart={onRestart} />;
    if (part.id === 'admin-mode') return <AdminMode harnessCommands={settings.harnessCommands} general={general} />;
    if (part.id === 'updates') return <Updates view={builds} settings={settings} change={change} waits={general.restartWaits} onUpdate={onUpdate} onCheck={onUpdateCheck} />;
    if (part.id === 'builds') return <Builds view={builds} onApply={onApply} onRollBack={onRollBack} />;
    return rows.map((row) => <PageRow key={row.name} row={row} />);
  };
  const filterField = (
    <input
      ref={searchBox}
      type="search"
      aria-label="Filter settings"
      placeholder="Find a setting"
      className={phone ? 'pr-2' : undefined}
      value={filter}
      data-keeps-esc={filter === '' ? undefined : true}
      onChange={(event) => look(event.target.value)}
      onKeyDown={(event) => event.key === 'Escape' && look('')}
    />
  );
  const filterBox = (
    <label className={phone ? 'phone-find' : 'chip find-chip settings-filter'}>
      <Icon name="search" className={phone ? 'size-4 flex-none text-faint' : 'size-3 flex-none text-faint'} />
      {filterField}
    </label>
  );
  return (
    <PickedSettings value={picked ?? null}>
      <SyncSwitches value={pairedPc ? settings.devices.sync : null}>
        <div data-testid="settings" className="settings-page @container/settings">
          {phone && open !== undefined && <PhoneTitle title={open.name} back={() => onSection(null)} first={linked.current} />}
          {(!phone || open === undefined) && (
            <header className="settings-head">
              {!phone && <h1 className="text-xl">Settings</h1>}
              {filterBox}
            </header>
          )}
          {phone && (
            <nav aria-label="Sections" hidden={!listed} className="settings-list">
              {groups.map(([group, title]) => {
                const items = all.filter((item) => item.group === group);
                return (
                  <div key={group} role="group" aria-label={title ?? 'General'}>
                    {title !== null && <p className="sheet-heading">{title}</p>}
                    {items.map((item) => (
                      <SheetRow key={item.id} icon={<Icon name={item.icon} />} label={item.name} detail={((touch ? item.phoneLine : undefined) ?? item.line) || undefined} value={<Icon name="right" className="size-4" />} onSelect={() => go(item.id)} />
                    ))}
                  </div>
                );
              })}
            </nav>
          )}
          {!phone && (
            <div className="settings-pick">
              <Choice label="Section" value={query === '' ? (open?.id ?? '') : ''} options={[...(query === '' ? [] : [{ value: '', label: 'All sections' }]), ...all.map((item, index) => ({ value: item.id, label: item.name, line: index > 0 && all[index - 1]?.group !== item.group }))]} onChange={(id) => id !== '' && go(id)} />
            </div>
          )}
          {!listed && (
            <div className="settings-main">
              {!phone && (
                <nav aria-label="Sections" onKeyDown={step} className="settings-nav">
                  {groups.map(([group, title]) => (
                    <div key={group} role="group" aria-label={title ?? 'General'} className="flex flex-col pb-2">
                      {title !== null && <span className="px-[15px] pt-1 pb-0.5 text-sm text-faint">{title}</span>}
                      {all
                        .filter((item) => item.group === group)
                        .map((item) => {
                          const active = query === '' && item === open;
                          return (
                            <button key={item.id} ref={active ? current : undefined} type="button" tabIndex={active || (query !== '' && item === all[0]) ? 0 : -1} aria-current={active ? 'page' : undefined} className={`btn h-7 flex-none justify-start ${active ? 'edge' : 'btn-plain'} ${query === '' || shown.some(({ section: one }) => one === item) ? '' : 'opacity-45'}`} onClick={() => go(item.id)}>
                              {item.name}
                            </button>
                          );
                        })}
                    </div>
                  ))}
                </nav>
              )}
              <div ref={body} data-fields-keep-esc="" onKeyDown={(event) => event.key === 'Escape' && event.target instanceof HTMLElement && event.target.blur()} className="settings-body">
                {shown.length === 0 && query !== '' && <p className="px-3.5 text-muted">No setting matches "{query}".</p>}
                <ResetUndo value={undoable}>
                  {shown.map(({ section: item, parts }) => (
                    <section key={item.id} aria-labelledby={`settings-${item.id}`} className="settings-section">
                      <header data-alone={query === '' || undefined} className="settings-title">
                        <h2 id={`settings-${item.id}`} className="text-lg font-semibold">
                          {query === '' ? (
                            item.name
                          ) : (
                            <button type="button" title={`Open ${item.name}`} className="hover:text-acc2" onClick={() => go(item.id)}>
                              {item.name}
                            </button>
                          )}
                        </h2>
                        {query === '' && item.line !== '' && <p className="text-sm text-muted">{(touch ? item.phoneLine : undefined) ?? item.line}</p>}
                      </header>
                      {parts.map((one) => (
                        <div key={one.part.id} data-settings-part={one.part.id} className="settings-part">
                          {one.part.name !== null && <h3 className="setting-part">{one.part.name}</h3>}
                          <SettingsFilter value={one.filter}>
                            <SettingWords value={otherWordsOf(one.part)}>{contentOf(one)}</SettingWords>
                          </SettingsFilter>
                        </div>
                      ))}
                    </section>
                  ))}
                </ResetUndo>
              </div>
            </div>
          )}
        </div>
      </SyncSwitches>
    </PickedSettings>
  );
}
