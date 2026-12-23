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
import { colorRows } from './ColorScheme.tsx';
import { matchesFilter, SettingRow, SettingsFilter, SyncSwitches } from './SettingRow.tsx';
import { arrived, templateError } from './promptTemplates.ts';
import { useTaps } from './compact/ScreenFacts.tsx';
import type { SlashCommand } from '@harness/protocol/slash';
import { day, fullTime, stamp } from '@harness/protocol/when';
import type { ExtensionAbout } from '@harness/extension-api';
import { deviceSettingNames } from './devices/shares.ts';
import { remote } from './bridge.ts';
import { barAt, barColumns, setBar, type RailNode } from '@harness/protocol/rail-tree';
import { ScrollBarRows } from './scrollBars.tsx';

export type Change = (key: PageKey, value?: unknown) => void;

export type Row = { name: string; words?: string; changed: boolean; reset?(): void; control: ReactNode; note?: ReactNode; setting?: PageKey; restore?(): void };

const PickedSettings = createContext<readonly string[] | null>(null);

export type GeneralFacts = { autostart: AutostartState | null | undefined; onAutostart(on: boolean): void; riderFound: string | null; onPickRider?: (() => void) | undefined; onRebuildIndex?(): void; models?: ModelList; commands?: readonly SlashCommand[]; adminSessions?: ReactNode; adminLog?: ReactNode };

const noGeneral: GeneralFacts = { autostart: null, onAutostart: () => {}, riderFound: null, onPickRider: () => {} };

type Group = 'top' | 'look' | 'work' | 'panels' | 'pages' | 'app';

type Section = { id: string; name: string; group: Group; names?: readonly string[]; rows?(settings: PageSettings, change: Change, general: GeneralFacts): Row[]; extension?: Extensions['settingsSections'][number] };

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

const flairLabels: Record<Flair, string> = { origin: 'Origin', activity: 'Last activity', project: 'Project', worktree: 'Worktree', created: 'Created', device: 'Device', imported: 'Imported' };

const sortLabels: Record<SessionSort['by'], string> = { activity: 'Last activity', created: 'Created', viewed: 'Last viewed', length: 'Length', name: 'Name', device: 'Device' };

function directions(by: SessionSort['by']): [SessionSort['direction'], string][] {
  if (by === 'name') return [['asc', 'A to Z'], ['desc', 'Z to A']];
  if (by === 'length') return [['desc', 'Longest first'], ['asc', 'Shortest first']];
  if (by === 'device') return [['asc', 'This Device first'], ['desc', 'This Device last']];
  return [['desc', 'Newest first'], ['asc', 'Oldest first']];
}

function Select<T extends string | number>({ name, value, choices, disabled, onChange }: { name: string; value: T; choices: [T, string][]; disabled?: boolean; onChange(value: T): void }) {
  return <Choice label={name} value={value} options={choices.map(([choice, label]) => ({ value: choice, label }))} disabled={disabled} onChange={onChange} />;
}

function CompactSizeField({ onPick }: { onPick(value: CompactWindow): void }) {
  const [text, setText] = useState('');
  const [bad, setBad] = useState(false);
  const save = (): void => {
    const value = parseCompactWindow(text);
    if (value === null) return setBad(true);
    onPick(value);
    setText('');
  };
  return (
    <>
      <input
        aria-label="Custom Auto-compact window"
        placeholder="Custom, such as 450k"
        className="chip w-44"
        value={text}
        onChange={(event) => {
          setText(event.target.value);
          setBad(false);
        }}
        onKeyDown={(event) => {
          if (event.key === 'Enter') save();
        }}
        onBlur={() => text.trim() !== '' && save()}
      />
      {bad && <span role="alert" className="text-red">A size from 100k to 1M</span>}
    </>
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
    <span className="flex">
      <span className="relative flex" style={{ '--gutter': gutter } as CSSProperties}>
        <textarea
          ref={area}
          aria-label="Activity phrases"
          spellCheck={false}
          className="numbered-area h-48 w-72 resize-y rounded-[3px] border border-line2 bg-well py-1.5 pr-2.5 font-mono text-[12px] leading-[18px] text-text outline-none focus:border-acc-line"
          {...typed}
          onScroll={measure}
          onChange={(event) => {
            setText(event.target.value);
            sent.current.add(JSON.stringify(phrasesOf(event.target.value)));
            onChange(phrasesOf(event.target.value));
          }}
        />
        <div aria-hidden="true" className="numbered-lines font-mono text-[12px] leading-[18px]" style={{ width: box.width, height: box.height }}>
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
      className="h-28 w-[520px] resize-y rounded-[3px] border border-line2 bg-well px-2.5 py-1.5 text-[12.5px] leading-[18px] text-text outline-none focus:border-acc-line"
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
    <button type="button" aria-label={asked ? undefined : `Delete /${name}`} className={`btn btn-plain ${asked ? 'text-red' : 'text-muted'}`} onBlur={() => setAsked(false)} onClick={() => (ask && !asked ? setAsked(true) : (setAsked(false), onDelete()))}>
      {asked ? 'Delete it?' : 'Delete'}
    </button>
  );
}

function PromptTemplates({ value, commands, onChange }: { value: readonly PromptTemplate[]; commands: readonly SlashCommand[]; onChange(value: PromptTemplate[]): void }) {
  const [list, setList] = useState<PromptTemplate[]>([...value]);
  const typing = useRef(false);
  const saved = useRef({ list: value, sent: new Set<string>() });
  const added = useRef(false);
  const stored = JSON.stringify(value);
  useEffect(() => {
    const { list: before, sent } = saved.current;
    saved.current = { list: value, sent };
    if (typing.current && sent.has(stored)) return;
    sent.clear();
    setList((current) => (typing.current ? arrived(current, before, value) : [...value]));
  }, [stored]);
  const update = (next: PromptTemplate[]): void => {
    setList(next);
    if (!next.every((_, index) => templateError(next, index, commands) === null)) return;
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
              <input aria-label="Template name" autoFocus={added.current && index === list.length - 1} placeholder="name" aria-invalid={error !== null} spellCheck={false} className="field h-7 w-56 px-2 font-mono text-[12.5px]" value={item.name} onChange={(event) => edit(index, { name: event.target.value })} />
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
              className="h-40 w-[520px] max-w-full resize-y rounded-[3px] border border-line2 bg-well px-2.5 py-1.5 font-mono text-[12px] leading-[18px] text-text outline-none focus:border-acc-line"
              value={item.text}
              onChange={(event) => edit(index, { text: event.target.value })}
            />
          </span>
        );
      })}
      <button
        type="button"
        className="btn btn-secondary self-start"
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
    <input
      aria-label="Subagent limit"
      inputMode="numeric"
      placeholder={String(engineSubagentLimit)}
      className="field h-7 w-24 px-2"
      {...typed}
      onChange={(event) => {
        const text = event.target.value.replace(/\D/g, '');
        setText(text);
        const next = limitOf(text);
        if (next !== null) onChange(next);
      }}
    />
    {limitOf(typed.value) === null && <span role="alert" className="text-red">A number from 1</span>}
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
    <div role="radiogroup" aria-label={name} onKeyDown={key} className="flex max-w-[37.5rem] flex-wrap gap-2">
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
          className="answer w-36 flex-col items-stretch gap-2.5"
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
          <span className="flex items-center gap-2 text-[12.5px]">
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
    <div role="radiogroup" aria-label="Tab design" onKeyDown={key} className="flex min-w-0 flex-wrap gap-2">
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
          className="answer w-[440px] max-w-full flex-col items-stretch gap-2.5"
        >
          <span aria-hidden="true" className="flex flex-col gap-2 overflow-hidden">
            <TabSample design={design} form="expanded" />
            <TabSample design={design} form="squished" />
          </span>
          <span className="flex items-center gap-2 text-[12.5px]">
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

function WaterPicker({ value, onChange }: { value: WaterLook; onChange(look: WaterLook): void }) {
  const cells = useRef<Array<HTMLButtonElement | null>>([]);
  const pick = (index: number): void => {
    const look = waterLooks[index];
    if (look === undefined) return;
    onChange(look);
    cells.current[index]?.focus();
  };
  const key = (event: KeyboardEvent<HTMLDivElement>): void => {
    const at = waterLooks.indexOf(value);
    const moves: Record<string, number> = { ArrowLeft: at - 1, ArrowUp: at - 1, ArrowRight: at + 1, ArrowDown: at + 1, Home: 0, End: waterLooks.length - 1 };
    const next = moves[event.key];
    if (next === undefined) return;
    event.preventDefault();
    pick(next);
  };
  return (
    <div role="radiogroup" aria-label="Background animation look" onKeyDown={key} className="flex max-w-[37.5rem] flex-wrap gap-2">
      {waterLooks.map((look, index) => (
        <button
          key={look}
          ref={(element) => {
            cells.current[index] = element;
          }}
          type="button"
          role="radio"
          aria-checked={look === value}
          aria-label={waterNames[look]}
          title={waterHints[look]}
          tabIndex={look === value ? 0 : -1}
          data-on={look === value || undefined}
          onClick={() => pick(index)}
          className="answer gap-2 text-[12.5px]"
        >
          <span className="radio-mark" data-on={look === value || undefined} />
          {waterNames[look]}
        </button>
      ))}
    </div>
  );
}

function simple<K extends PageKey>(settings: PageSettings, change: Change, key: K, name: string, control: (value: PageSettings[K], set: (value: PageSettings[K]) => void) => ReactNode, note?: ReactNode): Row {
  return { name, changed: !isDefault(key, settings[key]), reset: () => change(key, undefined), control: control(settings[key], (value) => change(key, value)), setting: key, restore: () => change(key, settings[key]), ...(note === undefined ? {} : { note }) };
}

const withOwnReset = ({ reset: _reset, ...row }: Row): Row => row;

const adminRow = (name: string, control: ReactNode): Row => ({ name, changed: false, control });

function flairRows(settings: PageSettings, change: Change, devices: boolean): Row[] {
  const full = { ...defaultSettings, ...settings };
  const without = (flair: Flair) => Object.fromEntries(Object.entries(settings.flairs).filter(([name]) => name !== flair));
  return flairNames.filter((flair) => devices || flair !== 'device' || settings.flairs.device !== undefined).map((flair) => {
    const name = `${flairLabels[flair]} flair`;
    const set = (on: boolean): void => {
      const rest = without(flair);
      change('flairs', { ...rest, [flair]: on });
    };
    return { name, changed: settings.flairs[flair] !== undefined, reset: () => change('flairs', Object.keys(without(flair)).length === 0 ? undefined : without(flair)), control: <Switch name={name} on={flairOn(full, flair)} onChange={set} /> };
  });
}

const generalRows = (settings: PageSettings, change: Change, general: GeneralFacts): Row[] => [
  {
    name: 'Autostart',
    changed: general.autostart != null && general.autostart !== 'on',
    reset: () => general.onAutostart(true),
    control: (
      <>
        {general.autostart === undefined ? <Wait text="Reading the autostart entry…" /> : <Toggle label="Autostart" checked={general.autostart === 'on'} disabled={general.autostart === null} onChange={general.onAutostart} />}
        {general.autostart === 'off-in-task-manager' && <span className="text-muted">Turned off in Task Manager</span>}
        {general.autostart === null && <span className="text-muted">{general.onPickRider === undefined ? 'Only the window on the PC itself can change this.' : 'Not known'}</span>}
      </>
    ),
  },
  simple(settings, change, 'riderPath', 'Rider path', (value) => (
    <>
      <span className="max-w-[520px] truncate" title={value ?? general.riderFound ?? undefined}>
        {value ?? general.riderFound ?? 'No rider64.exe found'}
      </span>
      {general.onPickRider !== undefined && (
        <button type="button" aria-label="Pick rider64.exe" className="btn btn-secondary h-7" onClick={general.onPickRider}>
          Pick…
        </button>
      )}
    </>
  )),
  simple(settings, change, 'zoom', 'Zoom', (value, set) => <Select name="Zoom" value={value} choices={zoomSteps.map((step): [Zoom, string] => [step, `${step}%`])} onChange={set} />),
  withOwnReset(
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
      'A click on a column head sorts a list, and the list keeps the sort.',
    ),
  ),
];

export const sidebarRows = (settings: PageSettings, change: Change, devices: boolean): Row[] => [
  simple(settings, change, 'grouping', 'Grouping', (value, set) => (
    <Select name="Grouping" value={value} choices={([['project', 'By Project'], ['device', 'By Device'], ['none', 'None']] as [PageSettings['grouping'], string][]).filter(([choice]) => devices || choice !== 'device' || value === 'device')} onChange={set} />
  )),
  simple(settings, change, 'sessionSort', 'Session sort', (value, set) => (
    <>
      <Select name="Session sort" value={value.by} choices={(Object.entries(sortLabels) as [SessionSort['by'], string][]).filter(([by]) => devices || by !== 'device' || value.by === 'device')} onChange={(by) => set({ by, direction: by === 'name' || by === 'device' ? 'asc' : 'desc' })} />
      <Select name="Session sort direction" value={value.direction} choices={directions(value.by)} onChange={(direction) => set({ ...value, direction })} />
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
  simple(settings, change, 'filterMode', 'Filter mode', (value, set) => (
    <Select name="Filter mode" value={value} choices={[['both', 'Projects and Sessions'], ['projects', 'Only Projects'], ['sessions', 'Only Sessions']]} onChange={set} />
  )),
  simple(settings, change, 'filterActive', 'Only active Sessions', (value, set) => <Switch name="Only active Sessions" on={value} onChange={set} />),
  simple(settings, change, 'filterUnread', 'Only unread Sessions', (value, set) => <Switch name="Only unread Sessions" on={value} onChange={set} />),
];

const videoShows = (settings: PageSettings): boolean => settings.thinkingVideo !== 'off' || agentsVideoOn(settings);

const noVideo = 'Has no effect now: the Thinking video and the Agents running video are off.';

const globalChoices = [
  { value: claudeCodeChoice, name: 'Claude Code setting' },
  { value: lastUsedChoice, name: 'Last used' },
];

const defaultRow = (settings: PageSettings, change: Change, general: GeneralFacts, key: 'defaultModel' | 'defaultEffort' | 'defaultPermissionMode', which: DefaultKey, name: string): Row =>
  simple(settings, change, key, name, (value, set) => <DefaultChoice label={name} which={which} value={value} specials={globalChoices} models={general.models ?? noModels} onPick={(next) => set(next as typeof value)} />);

const sections: Section[] = [
  { id: 'general', name: 'General', group: 'top', rows: generalRows },
  {
    id: 'sidebar',
    name: 'Sidebar',
    group: 'panels',
    rows: (settings, change) => sidebarRows(settings, change, true),
  },
  {
    id: 'chat',
    name: 'Chat',
    group: 'work',
    rows: (settings, change) => [
      simple(settings, change, 'defaultTranscriptView', 'Default Transcript view', (value, set) => (
        <Select name="Default Transcript view" value={value} choices={[['normal', 'Normal'], ['thinking', 'Thinking'], ['verbose', 'Verbose']]} onChange={set} />
      )),
      simple(settings, change, 'proseWidth', 'Prose width', (value, set) => <Select name="Prose width" value={value} choices={[['text', '800 px of text'], ['full', 'Full']]} onChange={set} />),
      simple(settings, change, 'chatWrap', 'Wrap text in a narrow chat', (value, set) => <Switch name="Wrap text in a narrow chat" on={value} onChange={set} />),
      { ...simple(settings, change, 'imagePreviewHeight', 'Image preview height', (value, set) => (
        <Select name="Image preview height" value={value} choices={previewHeights.map((height): [PreviewHeight, string] => [height, `${height} px`])} onChange={set} />
      )), words: 'picture' },
      { ...simple(settings, change, 'pictureZoomSpeed', 'Picture zoom speed', (value, set) => (
        <>
          <Select name="Picture zoom speed" value={value} choices={pictureZoomSpeeds.map((speed): [PictureZoomSpeed, string] => [speed, `${pictureZoomNames[speed]}, ${speed}%`])} onChange={set} />
          <span className="text-muted">How much one step of the mouse wheel, held with Ctrl, zooms an open picture.</span>
        </>
      )), words: 'image' },
      { ...simple(settings, change, 'pathPreviews', 'Previews of picture paths', (value, set) => (
        <Switch name="Previews of picture paths" on={value} onChange={set} />
      ), 'Shows a small preview of each picture file that a path names, in the Prompt box and in your sent Prompts. The Prompt sends only the path.'), words: 'image' },
      simple(settings, change, 'snippetWrap', 'Wrap long lines in snippets', (value, set) => <Switch name="Wrap long lines in snippets" on={value} onChange={set} />),
      simple(settings, change, 'snippetLineNumbers', 'Line numbers in snippets', (value, set) => <Switch name="Line numbers in snippets" on={value} onChange={set} />),
      simple(settings, change, 'spellCheck', 'Spell check', (value, set) => <Switch name="Spell check" on={value} onChange={set} />),
      simple(settings, change, 'fileLinkPrompt', 'Tell Claude how to name a file', (value, set) => (
        <Switch name="Tell Claude how to name a file" on={value} onChange={set} />
      ), (
        <>
          <span>Adds these lines to the system prompt of each new and each resumed Session of the Harness, so that the files that Claude names become links. A Session that runs gets the change at its next start. A Session that has Turns can keep its old system prompt until its next compaction.</span>
          <span className="italic">{fileLinkPrompt}</span>
        </>
      )),
      simple(settings, change, 'harnessCommands', 'Harness commands for Claude', (value, set) => (
        <Switch name="Harness commands for Claude" on={value} onChange={set} />
      ), 'Gives each new and each resumed Session of the Harness the commands /harness:new-session, /harness:find-session, /harness:overseer, /harness:harness-overseer, /harness:crew, and /harness:budget, and the Harness tools new_session, find_sessions, keep_warm, keep_going, move_session, and budget. A Session that runs gets the change at its next start.'),
      simple(settings, change, 'activityPhrases', 'Activity phrases', (value, set) => <PhraseList value={value} onChange={set} />, 'One phrase per line. The Activity line shows one of them while Claude works.'),
    ],
  },
  {
    id: 'visuals',
    name: 'Visuals',
    group: 'look',
    rows: (settings, change) => [
      simple(settings, change, 'tabDesign', 'Tab design', (value, set) => <TabDesignGallery value={value} onChange={set} />),
      simple(settings, change, 'mergeTopBar', 'Merge the top bar into the Tab row', (value, set) => <Switch name="Merge the top bar into the Tab row" on={value} onChange={set} />),
      {
        name: 'Scroll bars',
        changed: !isDefault('scrollBars', settings.scrollBars) || barColumns(settings.railTree ?? null).some((path) => barAt(settings.railTree ?? null, path) !== 'shown'),
        reset: () => {
          change('scrollBars', undefined);
          if (settings.railTree !== undefined) change('railTree', barColumns(settings.railTree).reduce<RailNode>((tree, path) => setBar(tree, path, 'shown') ?? tree, settings.railTree));
        },
        control: <ScrollBarRows />,
      },
      simple(settings, change, 'spinnerAnimation', 'Spinner animation', (value, set) => <LookGallery name="Spinner animation" looks={liveLooks} value={value} kind="spinner" onChange={set} />),
      simple(settings, change, 'runningDotAnimation', 'Running dot animation', (value, set) => <LookGallery name="Running dot animation" looks={dotLooks} value={value} kind="dot" onChange={set} />),
      simple(settings, change, 'taskbarAnimation', 'Taskbar animation', (value, set) => <LookGallery name="Taskbar animation" looks={taskbarLooks} value={value} kind="taskbar" onChange={set} />),
      simple(settings, change, 'glyphWater', 'Background animation', (value, set) => (
        <>
          <Switch name="Background animation" on={value} onChange={set} />
          <span data-testid="water-preview" className={`relative block h-[200px] w-[600px] max-w-full overflow-hidden rounded-[3px] border border-line ${value ? '' : 'opacity-40'}`}>
            <GlyphWater look={settings.glyphWaterLook} still={!value} />
          </span>
        </>
      ), 'The field of code characters behind the New Session page, the Starting page, a Session that opens, and an empty search result.'),
      simple(settings, change, 'glyphWaterLook', 'Background animation look', (value, set) => <WaterPicker value={value} onChange={set} />, settings.glyphWater ? undefined : 'Shows only when the Background animation is on.'),
      simple(settings, change, 'thinkingVideo', 'Thinking video', (value, set) => (
        <>
          <Select name="Thinking video" value={value} choices={[['off', 'Off'], ['background', 'Behind the chat'], ['block', 'Above the Activity line']]} onChange={set} />
          {value !== 'off' && (
            <span data-testid="thinking-video-preview" className="relative block h-[100px] w-[240px] overflow-hidden rounded-[3px] border border-line">
              <ThinkingVideo block />
            </span>
          )}
        </>
      )),
      {
        name: 'Agents running video',
        changed: settings.agentsVideo !== undefined,
        reset: () => change('agentsVideo', undefined),
        control: (
          <>
            <Switch name="Agents running video" on={agentsVideoOn(settings)} onChange={(on) => change('agentsVideo', on)} />
            {agentsVideoOn(settings) && (
              <span data-testid="agents-video-preview" className="relative block h-[100px] w-[240px] overflow-hidden rounded-[3px] border border-line">
                <ThinkingVideo block clip="agents" />
              </span>
            )}
          </>
        ),
        note: 'Shows in place of the Thinking video while a Session has running subagents, in the place that the Thinking video uses, or behind the chat when the Thinking video is Off. While you set no value, it follows the Thinking video: it is off only when the Thinking video is Off.',
      },
      simple(settings, change, 'thinkingVideoFit', 'Thinking video fit', (value, set) => (
        <Select name="Thinking video fit" value={value} choices={[['fill', 'Fill the area'], ['fit', 'Show the whole clip'], ['width', 'Match the width'], ['height', 'Match the height']]} onChange={set} />
      ), videoShows(settings) ? undefined : noVideo),
      simple(settings, change, 'thinkingVideoBacking', 'Thinking video backing', (value, set) => (
        <>
          <Range slow label="Thinking video backing" min={0} max={100} step={5} value={value} onChange={set} className="w-[240px]" />
          <span data-testid="thinking-video-backing" className="font-mono text-[11.5px] text-muted">{value}%</span>
        </>
      ), videoShows(settings) ? 'How dark the ground behind the text is while a video plays behind the chat.' : noVideo),
      simple(settings, change, 'thinkingVideoBackingShape', 'Thinking video backing shape', (value, set) => (
        <Select name="Thinking video backing shape" value={value} choices={[['box', 'Box behind each reply'], ['halo', 'Halo around the letters']]} onChange={set} />
      ), videoShows(settings) ? undefined : noVideo),
    ],
  },
  { id: 'colors', name: 'Colors', group: 'look', rows: colorRows },
  {
    id: 'new-session',
    name: 'New Session',
    group: 'work',
    rows: (settings, change, general) => [
      defaultRow(settings, change, general, 'defaultModel', 'model', 'Default model'),
      defaultRow(settings, change, general, 'defaultEffort', 'effort', 'Default effort'),
      defaultRow(settings, change, general, 'defaultPermissionMode', 'permissionMode', 'Default permission mode'),
      ...(isDefault('newSessionDevicesOff', settings.newSessionDevicesOff)
        ? []
        : [
            simple(settings, change, 'newSessionDevicesOff', 'Devices of the New Session lists', () => (
              <button type="button" className="btn btn-secondary" onClick={() => change('newSessionDevicesOff', undefined)}>
                Show all Devices
              </button>
            ), `The New Session form hides the Projects of ${settings.newSessionDevicesOff.length === 1 ? '1 Device' : `${settings.newSessionDevicesOff.length} Devices`}. The Device icons on the form change it.`),
          ]),
      simple(settings, change, 'autoCompactWindow', 'Auto-compact window', (value, set) => (
        <>
          <Select name="Auto-compact window" value={value} choices={[...compactChoices, ...(compactChoices.includes(value) ? [] : [value])].map((choice): [CompactWindow, string] => [choice, choice === compactMost ? '1M · full window' : compactLabel(choice)])} onChange={set} />
          <CompactSizeField onPick={set} />
        </>
      ), 'Each Session that has no value of its own compacts near this size, or near the window of its model when that is smaller. A Session can have its own value: the chip in the Prompt row, the Context Module, and /autocompact set it. Auto lets Claude Code pick the window for the model: on most 1M models it compacts near 400k, for lower usage. 1M · full window compacts near the full window of the model.'),
    ],
  },
  {
    id: 'prompt-templates',
    name: 'Prompt templates',
    group: 'work',
    rows: (settings, change, general) => [simple(settings, change, 'promptTemplates', 'Prompt templates', (value, set) => <PromptTemplates value={value} commands={general.commands ?? []} onChange={set} />, 'Type / and the name in the Prompt box, and the Harness puts the text in its place. Nothing is sent until you send the Prompt.')],
  },
  {
    id: 'subagents',
    name: 'Subagents',
    group: 'work',
    rows: (settings, change) => [
      simple(settings, change, 'subagentLimit', 'Subagent limit', (value, set) => (
        <SubagentLimit value={value} onChange={set} />
      ), `The count of subagents that one Session runs at once. The Engine refuses an Agent call over the limit. With no value, the Engine uses its own limit, ${engineSubagentLimit} now. Each Engine reads the value at its start, so an Engine that runs keeps its old limit until its next start.`),
    ],
  },
  {
    id: 'keep-going',
    name: 'Keep going',
    group: 'work',
    rows: (settings, change) => [
      simple(settings, change, 'keepGoingMinutes', 'Idle time before a keep-going Prompt', (value, set) => (
        <Select name="Idle time before a keep-going Prompt" value={value} choices={keepGoingMinuteChoices.map((minutes): [number, string] => [minutes, minutes === 1 ? '1 minute' : `${minutes} minutes`])} onChange={set} />
      )),
      simple(settings, change, 'keepGoingPrompt', 'Keep-going Prompt', (value) => <KeepGoingPrompt value={value} onChange={(next) => change('keepGoingPrompt', next)} />),
    ],
  },
  {
    id: 'admin-mode',
    group: 'work',
    name: 'Admin mode',
    rows: (settings, _change, general) => [
      adminRow(
        'What Admin mode does',
        <span className="text-muted">
          The shield button in the Prompt row turns it on for one Session. In a New Session form, it turns it on for the Session that this form starts. Windows then asks you one time, and a small helper of the Harness runs with administrator rights. The agent of that Session can then run a command as administrator. It can also read the dialogs on the screen and press their buttons, and the Harness tells it to press only a dialog of its own work. So it does not stand still while you are away.
          {!settings.harnessCommands && ' It needs Chat > Harness commands for Claude, which is off now.'}
        </span>,
      ),
      adminRow(
        'What it does not do',
        <span className="text-muted">
          It cannot answer the question of Windows itself, a password, a sign-in, or a payment. It does not change the settings of Windows. Another Device and the phone cannot turn it on, but a Prompt that they send to this Session can use it. The agent of another Session can send it a Prompt only when that Session has Admin mode on too. An agent on another PC of yours can also run commands with administrator rights on this PC, but only while you have Admin mode on in its Session and in a Session here, and while this PC shares Agents and Terminal with that PC. The log names each of these commands. A Fork does not get it, and a new Session gets it only from the shield of its own form. The rights end when no Session and no form has the mode on, when the Harness quits, and when the PC restarts. A restart that an update needs waits until the mode is off. A program that a command left running keeps its rights until it ends. While the mode is on, treat the Session as an administrator: each program that runs as you can try to use the same way in.
        </span>,
      ),
      adminRow('Sessions with Admin mode', general.adminSessions),
      adminRow('Log of the commands', general.adminLog),
    ],
  },
  {
    id: 'keep-warm',
    name: 'Keep warm',
    group: 'work',
    rows: (settings, change) => [
      simple(settings, change, 'keepWarmHours', 'How long Keep warm lasts', (value, set) => (
        <Select name="How long Keep warm lasts" value={value} choices={keepWarmHourChoices.map((hours): [number, string] => [hours, hours === 1 ? '1 hour' : `${hours} hours`])} onChange={set} />
      )),
      simple(settings, change, 'keepWarmMinutes', 'Time between two Keep warm pings', (value, set) => (
        <Select name="Time between two Keep warm pings" value={value} choices={keepWarmMinuteChoices.map((minutes): [number, string] => [minutes, `${minutes} minutes`])} onChange={set} />
      ), 'The cache lasts 1 hour, and a ping that comes after the hour reads the whole context with no cache, so 55 minutes leaves a safe margin.'),
    ],
  },
  {
    id: 'session-names',
    name: 'Session names',
    group: 'work',
    rows: (settings, change) => [
      simple(settings, change, 'sessionNames', 'Name a Session that has no name', (value, set) => <Switch name="Name a Session that has no name" on={value} onChange={set} />),
      simple(settings, change, 'sessionNameModel', 'Model for Session names', (value, set) => (
        <Select name="Model for Session names" value={value} disabled={!settings.sessionNames} choices={[['haiku', 'Haiku'], ['sonnet', 'Sonnet'], ['opus', 'Opus']]} onChange={set} />
      ), settings.sessionNames ? undefined : 'Works only when the switch above is on.'),
    ],
  },
  {
    id: 'terminal',
    name: 'Terminal',
    group: 'work',
    rows: (settings, change) => [
      simple(settings, change, 'defaultShell', 'Default shell', (value, set) => (
        <Select name="Default shell" value={value} choices={[['powershell', 'Windows PowerShell'], ['git-bash', 'Git Bash'], ['cmd', 'Command Prompt']]} onChange={set} />
      )),
    ],
  },
  {
    id: 'status-rail',
    name: 'Status line and rail',
    group: 'panels',
    rows: (settings, change) => [
      simple(settings, change, 'statusLine', 'Status line layout', () => <span className="text-muted">Drag a Module in the status line to move it. Right-click one to add or remove it.</span>),
      simple(settings, change, 'statusLineRows', 'Rows of the status line', (value, set) => (
        <Select name="Rows of the status line" value={value} choices={Array.from({ length: statusRowLimit }, (_, index): [number, string] => [index + 1, index === 0 ? '1 row' : `${index + 1} rows`])} onChange={set} />
      ), 'Right-click a Module or an empty slot to add or remove a row there. With fewer rows, the Modules of a removed row move to the free slots of the nearest rows.'),
      simple(settings, change, 'moduleOptions', 'Module options', () => <span className="text-muted">Right-click a Module of the status line.</span>),
      simple(settings, change, 'moduleSizes', 'Module sizes', () => <span className="text-muted">Right-click a Module of the status line and pick a size.</span>),
      {
        name: 'Rail layout',
        changed: !isDefault('railLayout', settings.railLayout) || settings.railTree !== undefined,
        reset: () => {
          change('railTree', undefined);
          change('railLayout', undefined);
        },
        control: <span className="text-muted">Drag the title of a Module in the rail to move it.</span>,
      },
    ],
  },
  { id: 'search', name: 'Search', group: 'pages', rows: (settings, change, general) => [{ name: 'Rebuild index', changed: false, control: <RebuildIndex onRebuild={general.onRebuildIndex} /> }, ...agentSearchRows(settings, change, general.models ?? noModels)] },
  { id: 'devices', name: 'Devices', group: 'app', names: deviceSettingNames },
  { id: 'windows', name: 'Windows', group: 'app', names: ['Window presets', 'Window shortcuts'] },
  { id: 'keys', name: 'Keys', group: 'app', names: ['Key map', 'Keyboard shortcuts'] },
  { id: 'extensions', name: 'Extensions', group: 'app' },
  { id: 'updates', name: 'Updates', group: 'app', names: ['Check for updates', 'Check at startup', 'Update now', 'Version', 'Show the screen facts'] },
  { id: 'builds', name: 'Builds', group: 'app', names: ['Roll back', 'Last apply'] },
  { id: 'engine', name: 'Engine', group: 'app', names: ['Account', 'Sign in', 'Sign out', 'Engine version', 'Shell of ! commands', '/config'] },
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
      {asked && <span className="text-muted">The index rebuilds. The Search page shows its progress.</span>}
    </>
  );
}

function accountText(account: AccountStatus): string {
  if (account.signedIn === null) return `Not known: ${account.error ?? 'claude auth status gave no answer.'}`;
  if (!account.signedIn) return 'Not signed in';
  return ['Signed in', account.email, account.organization, account.plan].filter((part) => part !== null).join(' · ');
}

function Engine({ facts, account, accountRound, onAccountRead, onDialog }: { facts: EngineFacts | null; account: AccountStatus | null; accountRound: number; onAccountRead(): void; onDialog(kind: DialogKind): void }) {
  useEffect(onAccountRead, [accountRound]);
  const rows: Array<[string, string]> = [
    ['Engine version', facts?.version ?? 'Not known'],
    ['Default model', facts?.model ?? 'Claude Code default'],
    ['Default effort', facts?.effort ?? 'Claude Code default'],
    ['Default permission mode', facts?.permissionMode ?? 'Claude Code default'],
    ['Shell of ! commands', facts?.defaultShell ?? 'Claude Code default'],
  ];
  return (
    <div className="flex flex-col gap-3">
      <table aria-label="Engine" className="w-full max-w-5xl table-fixed text-left">
        <tbody>
          <tr aria-label="Account">
            <th className="w-[clamp(11rem,30%,18rem)] py-1 pr-3 pl-3.5 font-normal">Account</th>
            <td className="py-1">
              <span className="flex flex-wrap items-center gap-2">
                {account === null ? <Wait text="Checking the account…" /> : <span className={`${account.signedIn === false ? 'text-red' : ''}`}>{accountText(account)}</span>}
                <button type="button" className="btn btn-secondary h-7" onClick={() => onDialog('login')}>
                  Sign in
                </button>
                <button type="button" className="btn btn-plain h-7 text-muted" onClick={onAccountRead}>
                  Check again
                </button>
              </span>
            </td>
          </tr>
          {rows.map(([name, text]) => (
            <tr key={name} aria-label={name}>
              <th className="w-[clamp(11rem,30%,18rem)] py-1 pr-3 pl-3.5 font-normal">{name}</th>
              <td className="py-1">{text}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <div className="flex gap-2 pl-3.5">
        <button type="button" className="btn btn-secondary" onClick={() => onDialog('logout')}>
          Sign out
        </button>
        <button type="button" aria-label="Claude Code /config" className="btn btn-secondary" onClick={() => onDialog('config')}>
          /config
        </button>
      </div>
      <p className="max-w-3xl pl-3.5 text-[12.5px] text-muted">The Harness reads these Claude Code settings and writes none. Account comes from claude auth status. Sign in, Sign out, and /config run in the terminal pane.</p>
    </div>
  );
}

function PageRow({ row }: { row: Row }) {
  const picked = use(PickedSettings);
  const changed = picked !== null && row.setting !== undefined ? picked.includes(row.setting) : row.changed;
  const [undo, setUndo] = useState<(() => void) | null>(null);
  useEffect(() => {
    if (changed) setUndo(null);
  }, [changed]);
  const reset = row.reset === undefined ? {} : { onReset: () => (setUndo(() => row.restore ?? null), row.reset?.()) };
  return (
    <SettingRow name={row.name} {...(row.setting === undefined ? {} : { setting: row.setting })} changed={changed} note={row.note} {...reset} {...(undo === null || changed ? {} : { onUndo: () => (setUndo(null), undo()) })}>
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
        rows: rows.filter((row) => row.context === context).map((row) => [`${row.keys.join(' or ')}${row.alone === true ? ' (a window with only this page)' : ''}`, row.title, ...(whole ? [row.keys.length === 0 ? '' : terminalText(row.terminal)] : [])]),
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
    <table aria-label={name} className="w-full max-w-5xl table-fixed text-left">
      <caption className="type-module-title py-2 text-left">{name}</caption>
      <thead className="text-muted">
        <tr>
          {head.map((cell, column) => (
            <SortHeader key={cell} list="settings.keys" column={keyColumns[column] ?? cell} className={`font-normal ${column === 0 ? 'w-[min(16rem,32%)]' : column === 2 ? 'w-[min(14rem,32%)]' : ''}`}>
              {cell}
            </SortHeader>
          ))}
        </tr>
      </thead>
      <tbody>
        {sorted.map((row, index) => (
          <tr key={index}>
            {row.map((cell, column) => (
              <td key={column} className={`py-0.5 pr-4 align-top ${column === 2 ? 'text-muted' : ''}`}>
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
    <div className="flex flex-col gap-4 pl-3.5">
      {outer === '' && (
        <div className="flex flex-col gap-2">
          <input type="search" aria-label="Filter keys" placeholder="Filter keys, such as ctrl+t or fork" className="chip w-72 max-w-full" value={own} data-keeps-esc={own === '' ? undefined : true} onChange={(event) => setOwn(event.target.value)} onKeyDown={(event) => event.key === 'Escape' && setOwn('')} />
          <p className="setting-note">The last column says what a key does while the focus is in a Terminal: the same thing, or it goes to the program that runs there. You cannot change the keys.</p>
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

export const commitsText = (channel: UpdateChannel): string | null => (channel.branch === 'release' ? null : `This copy follows ${channel.branch}, not a release. The update brings the commits of ${channel.branch} that the version that runs does not have yet, for example commits that a Session pushed and did not apply.`);

export const updateNowText = 'Update now downloads the new version, builds it, and switches to it. The window reloads or restarts, and Sessions keep working. A change of the Session host restarts all parts when no Session is busy and Admin mode is off.';

export function runningVersion({ builds, update }: BuildsView): string {
  const current = builds.find((build) => build.current);
  if (current === undefined) return update?.version != null ? versionText(update.version) : 'unknown';
  const number = current.version ?? (update?.version?.commit === current.commit ? update.version.number : undefined);
  return `${number ?? current.commit.slice(0, 7)}, build ${current.number}, from ${stamp(current.time)}`;
}

const updateCheckLabels: Record<UpdateCheckPeriod, string> = { day: 'Every 24 hours', week: 'Every week', month: 'Every month', never: 'Never' };

function Updates({ view, settings, change, onUpdate, onCheck }: { view: BuildsView; settings: PageSettings; change: Change; onUpdate(): void; onCheck(): void }) {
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
    <div className="flex flex-col gap-3">
      <section aria-label="Automatic checks" className="flex flex-col gap-1">
        <PageRow row={simple(settings, change, 'updateCheck', 'Check for updates', (value, set) => <Select name="Check for updates" value={value} choices={updateChecks.map((period): [UpdateCheckPeriod, string] => [period, updateCheckLabels[period]])} onChange={set} />)} />
        <PageRow row={simple(settings, change, 'updateCheckAtStart', 'Check at startup', (value, set) => <Switch name="Check at startup" on={value} onChange={set} />)} />
      </section>
      <section aria-label="Version" className="flex flex-col gap-1">
        <p data-testid="version-text" className="pl-3.5" title={current === undefined ? undefined : `Commit ${current.commit.slice(0, 7)}${current.uncommitted ? ' and changes' : ''}, built ${fullTime(current.time)}`} onClick={tapVersion}>
          Version {version}.
        </p>
        <PageRow row={simple(settings, change, 'screenFacts', 'Show the screen facts', (value, set) => <Switch name="Show the screen facts" on={value} onChange={set} />, 'A small box with the size, the zoom, and the layout of the window, for a fault report.')} />
        <p className="pl-3.5 text-muted">{update.channel != null ? `Updates come from ${sourceText(update.channel)}.` : 'Updates come from the git remote of the folder that the Harness was built from.'}</p>
        {update.channel != null && commitsText(update.channel) !== null && <p className="max-w-3xl pl-3.5 text-muted">{commitsText(update.channel)}</p>}
      </section>
      <section aria-label="Check" className="flex flex-col gap-1.5 pl-3.5">
        {checking && <Wait text="Looking for a new version." delay={0} />}
        {result !== null && (
          <p className={update.error != null ? 'text-acc' : ''}>
            {result}
            {update.available && (
              <>
                {' '}
                <WhatsNew update={update} />
              </>
            )}
          </p>
        )}
        <p className="text-muted">{update.checkedAt === null ? 'No check yet.' : `Last check: ${stamp(update.checkedAt)}.`}</p>
        <div className="flex gap-2">
          <BusyButton busy={checking} busyText="Checking…" className="btn btn-secondary" disabled={update.running} onClick={onCheck}>
            Check for updates
          </BusyButton>
          <BusyButton busy={update.running} busyText={update.step != null ? `Updating: ${stepNames[update.step]}…` : 'Updating…'} className="btn btn-primary" disabled={!update.available || running !== null || checking} onClick={onUpdate}>
            Update now
          </BusyButton>
        </div>
        <p className="max-w-3xl text-muted">{updateNowText}</p>
      </section>
      {update.last !== null && (
        <section aria-label="Last update" className="flex flex-col gap-1 pl-3.5">
          <h3 className="text-muted">Last update, {stamp(update.last.time)}</h3>
          {update.last.ok ? <p>{update.last.text}</p> : <pre className="max-h-48 overflow-auto rounded border border-line2 p-2 text-xs text-acc">{update.last.text}</pre>}
        </section>
      )}
    </div>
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
          <h3 className="text-muted">Last apply, {stamp(last.time)}</h3>
          <p>{last.ok ? `Build ${last.build} runs.` : `Build ${last.build} failed: ${last.error ?? 'no error text'} Build ${last.running} runs again.`}</p>
          {!last.ok && last.log !== '' && <pre className="max-h-48 overflow-auto rounded border border-line2 p-2 text-xs text-muted">{last.log}</pre>}
        </section>
      )}
      {lastGood !== undefined && (
        <BusyButton busy={running === 'roll-back'} busyText="Rolling back…" className="btn btn-secondary self-start" disabled={running !== null} onClick={onRollBack}>
          Roll back to build {lastGood.number}
        </BusyButton>
      )}
      <table aria-label="Builds" className="w-full max-w-5xl text-left">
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
            <tr key={build.number}>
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
                  <BusyButton aria-label={`Apply build ${build.number}`} busy={running === build.number} busyText="Applying…" className="btn btn-plain" disabled={running !== null} onClick={() => onApply(build.number)}>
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
  onSection(section: string): void;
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
  const set = (name: string, on: boolean): void => {
    const rest = Object.fromEntries(Object.entries(settings.extensions).filter(([other]) => other !== name));
    const next = on ? rest : { ...rest, [name]: false };
    onChange('extensions', Object.keys(next).length === 0 ? undefined : next);
  };
  const titled = builtIn.map((extension) => ({ ...extension, title: extension.about?.title ?? extension.name })).sort((a, b) => compareTextLoose(a.title, b.title));
  return (
    <div className="flex flex-col gap-1">
      <p className="setting-note pl-3.5">Each switch turns one part of the app off, with everything that its line names. A Session loses nothing.</p>
      {waiting.length > 0 && (
        <div role="status" className="flex flex-wrap items-center gap-3 pb-2 pl-3.5">
          <span>{server ? 'Restart the engine server and reload the window to apply the change.' : 'Reload the window to apply the change.'}</span>
          <button type="button" className="btn btn-secondary" onClick={() => onRestart(server ? ['window', 'server'] : ['window'])}>
            {server ? 'Restart now' : 'Reload window'}
          </button>
        </div>
      )}
      {titled.map((extension) => (
        <SettingRow key={extension.name} name={extension.title} setting="extensions" changed={!isOn(extension.name)} onReset={() => set(extension.name, true)} note={extension.about?.adds}>
          <Switch name={extension.title} on={isOn(extension.name)} onChange={(on) => set(extension.name, on)} />
        </SettingRow>
      ))}
    </div>
  );
}

const localSections: ReadonlySet<string> = new Set(['windows', 'updates', 'builds', 'admin-mode']);

export function SettingsPage({ settings, rows: keyRows, builds, extensionSections, section, onSection, onChange, onApply, onRollBack, onUpdate = () => {}, onUpdateCheck = () => {}, engine = null, account = null, accountRound = 0, onAccountRead = () => {}, onDialog = () => {}, general: generalFacts = noGeneral, builtIn = [], onRestart = () => {}, onRebuildIndex = () => {}, windows = null, devices = null, picked, pairedPc = false }: PageProps) {
  const general = { ...generalFacts, onRebuildIndex };
  const [filter, setFilter] = useState('');
  const searchBox = useSearchBox();
  const sectionList: Section[] = [
    ...sections.filter((item) => item.group !== 'app'),
    ...extensionSections.map((extension): Section => ({ id: extension.id, name: extension.title, group: extension.group ?? 'pages', names: extension.names, extension })),
    ...sections.filter((item) => item.group === 'app'),
  ].filter((item) => remote === null || !localSections.has(item.id));
  const all = groups.flatMap(([group]) => sectionList.filter((item) => item.group === group));
  const open = all.find((item) => item.id === (section === 'animations' ? 'visuals' : section)) ?? all[0];
  const query = filter.trim();
  const search = (words: string) => all.flatMap((item) => found(item, words));
  const exact = query === '' ? (open === undefined ? [] : [{ section: open, rows: open.rows?.(settings, onChange, general) ?? [], filter: '' }]) : search(query);
  const shown = exact.length > 0 ? exact : search(query.replace(/(\w{3})s\b/gi, '$1'));
  function found(item: Section, query: string): Array<{ section: Section; rows: Row[]; filter: string }> {
    const rows = item.rows?.(settings, onChange, general) ?? [];
    if (matchesFilter(item.name, query)) return [{ section: item, rows, filter: '' }];
    const some = rows.filter((row) => matchesFilter(`${row.name} ${row.words ?? ''}`, query));
    if (some.length > 0) return [{ section: item, rows: some, filter: '' }];
    if (item.id === 'keys' && keyTables(keyRows, query).length > 0) return [{ section: item, rows: [], filter: query }];
    if (item.id === 'extensions' && builtIn.some((extension) => matchesFilter(extension.about?.title ?? extension.name, query))) return [{ section: item, rows: [], filter: query }];
    return item.names?.some((name) => matchesFilter(name, query)) === true ? [{ section: item, rows: [], filter: item.extension === undefined ? '' : query }] : [];
  }
  const body = useRef<HTMLDivElement>(null);
  const current = useRef<HTMLButtonElement>(null);
  useLayoutEffect(() => {
    if (body.current !== null) body.current.scrollTop = 0;
    current.current?.scrollIntoView?.({ block: 'nearest' });
  }, [open?.id, query]);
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
  return (
    <PickedSettings value={picked ?? null}>
    <SyncSwitches value={pairedPc ? settings.devices.sync : null}>
    <div className="@container/settings flex min-h-0 flex-1 flex-col">
      <h1 className="p-6 pb-3 text-[15px] font-semibold">Settings</h1>
      <div className="px-6 pb-3">
        <input
          ref={searchBox}
          type="search"
          aria-label="Filter settings"
          placeholder="Filter settings"
          className="chip w-72 max-w-full"
          value={filter}
          data-keeps-esc={filter === '' ? undefined : true}
          onChange={(event) => setFilter(event.target.value)}
          onKeyDown={(event) => event.key === 'Escape' && setFilter('')}
        />
      </div>
      <div className="flex min-h-0 flex-1 gap-6 px-6 pb-6 @max-[40rem]/settings:flex-col @max-[40rem]/settings:gap-3">
        <span className="hidden @max-[40rem]/settings:block">
          <Choice label="Section" value={query === '' ? (open?.id ?? '') : ''} options={all.map((item, index) => ({ value: item.id, label: item.name, line: index > 0 && all[index - 1]?.group !== item.group }))} onChange={go} />
        </span>
        <nav aria-label="Sections" onKeyDown={step} className="flex w-48 flex-none flex-col overflow-y-auto pr-1 @max-[40rem]/settings:hidden">
          {groups.map(([group, title]) => (
            <div key={group} role="group" aria-label={title ?? 'General'} className="flex flex-col pb-1.5">
              {title !== null && <span className="px-3 pt-1 pb-0.5 text-[11.5px] text-faint">{title}</span>}
              {all
                .filter((item) => item.group === group)
                .map((item) => {
                  const active = query === '' && item === open;
                  return (
                    <button key={item.id} ref={active ? current : undefined} type="button" tabIndex={active || (query !== '' && item === all[0]) ? 0 : -1} aria-current={active ? 'page' : undefined} className={`btn h-7 flex-none justify-start ${active ? 'edge' : 'btn-plain'}`} onClick={() => go(item.id)}>
                      {item.name}
                    </button>
                  );
                })}
            </div>
          ))}
        </nav>
        <div ref={body} data-fields-keep-esc="" onKeyDown={(event) => event.key === 'Escape' && event.target instanceof HTMLElement && event.target.blur()} className="settings-body flex min-w-0 flex-1 flex-col gap-4 overflow-y-auto">
          {shown.length === 0 && <p className="text-muted">No setting matches the filter.</p>}
          {shown.map(({ section: item, rows, filter: inner }) => (
            <section key={item.id} className="flex flex-col gap-1">
              <h2 className="pb-2 text-[13px] font-semibold">{item.name}</h2>
              <SettingsFilter value={inner}>
                {item.extension !== undefined ? (
                  <ExtensionSection section={item.extension} />
                ) : item.id === 'engine' ? (
                  <Engine facts={engine} account={account} accountRound={accountRound} onAccountRead={onAccountRead} onDialog={onDialog} />
                ) : item.id === 'windows' ? (
                  windows
                ) : item.id === 'devices' ? (
                  devices
                ) : item.id === 'keys' ? (
                  <Keys rows={keyRows} />
                ) : item.id === 'extensions' ? (
                  <ExtensionSwitches settings={settings} builtIn={builtIn} onChange={onChange} onRestart={onRestart} />
                ) : item.id === 'updates' ? (
                  <Updates view={builds} settings={settings} change={onChange} onUpdate={onUpdate} onCheck={onUpdateCheck} />
                ) : item.id === 'builds' ? (
                  <Builds view={builds} onApply={onApply} onRollBack={onRollBack} />
                ) : (
                  rows.map((row) => <PageRow key={row.name} row={row} />)
                )}
              </SettingsFilter>
            </section>
          ))}
        </div>
      </div>
    </div>
    </SyncSwitches>
    </PickedSettings>
  );
}
