import { createContext, use, useEffect, useLayoutEffect, useRef, useState, type CSSProperties, type KeyboardEvent, type ReactNode } from 'react';
import type { BuildsView } from '@harness/protocol/builds';
import type { UpdateChannel, UpdateState, UpdateStep } from '@harness/protocol/update';
import { sortRows, type SortValue } from '@harness/protocol/list-sort';
import { claudeCodeChoice, effortLevels, fileLinkPrompt, lastUsedChoice, modelName, noModels, type AccountStatus, type DefaultKey, type EngineFacts, type ModelList } from '@harness/protocol/launch';
import type { DialogKind } from '@harness/protocol/terminals';
import { compactChoices, compactLabel, compactMost, parseCompactWindow, type CompactWindow } from '@harness/protocol/compact';
import type { AutostartState } from '@harness/protocol';
import { mouseRows, type KeyContext, type KeyRow, type TerminalRule } from '@harness/protocol/keys';
import { agentsVideoOn, defaultSettings, dotLooks, engineSubagentLimit, flairNames, flairOn, isDefault, keepGoingMinuteChoices, keepWarmHourChoices, keepWarmMinuteChoices, liveLooks, previewHeights, statusRowLimit, tabDesigns, taskbarLooks, updateChecks, waterLooks, zoomSteps, type DotLook, type Flair, type LiveLook, type PageKey, type PageSettings, type PreviewHeight, type PromptTemplate, type SessionSort, type TabDesign, type TaskbarLook, type UpdateCheckPeriod, type WaterLook, type Zoom } from '@harness/protocol/settings';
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
import { templateError } from './promptTemplates.ts';
import { useTaps } from './compact/ScreenFacts.tsx';
import type { SlashCommand } from '@harness/protocol/slash';
import { deviceSettingNames } from './devices/shares.ts';
import { remote } from './bridge.ts';

export type Change = (key: PageKey, value?: unknown) => void;

export type Row = { name: string; changed: boolean; reset(): void; control: ReactNode; setting?: PageKey };

const PickedSettings = createContext<readonly string[] | null>(null);

export type GeneralFacts = { autostart: AutostartState | null | undefined; onAutostart(on: boolean): void; riderFound: string | null; onPickRider(): void; onRebuildIndex?(): void; models?: ModelList; commands?: readonly SlashCommand[] };

const noGeneral: GeneralFacts = { autostart: null, onAutostart: () => {}, riderFound: null, onPickRider: () => {} };

type Section = { id: string; name: string; names?: string[]; rows?(settings: PageSettings, change: Change, general: GeneralFacts): Row[]; extension?: Extensions['settingsSections'][number] };

const contexts: KeyContext[] = ['Whole window', 'Prompt box', 'Card', 'Session view', 'Chat view', 'Find bar', 'Diff pane', 'Diff comment', 'Terminal', 'Sidebar', 'Sidebar filter', 'Continue list', 'Menu', 'Pages', 'Search page', 'Git page', 'Image preview', 'Large view'];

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
          if (event.key !== 'Enter') return;
          const value = parseCompactWindow(text);
          if (value === null) return setBad(true);
          onPick(value);
          setText('');
        }}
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

function PhraseList({ value, onChange, onReset }: { value: readonly string[]; onChange(value: string[]): void; onReset(): void }) {
  const { setText, ...typed } = useTypedText(value.join('\n'), (text) => JSON.stringify(phrasesOf(text)) === JSON.stringify(value));
  const area = useRef<HTMLTextAreaElement>(null);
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
    <span className="flex items-start gap-2">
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
      <button type="button" className="btn btn-secondary" disabled={isDefault('activityPhrases', value)} onClick={onReset}>
        Reset to default
      </button>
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

function PromptTemplates({ value, commands, onChange }: { value: readonly PromptTemplate[]; commands: readonly SlashCommand[]; onChange(value: PromptTemplate[]): void }) {
  const [list, setList] = useState<PromptTemplate[]>([...value]);
  const typing = useRef(false);
  const stored = JSON.stringify(value);
  useEffect(() => {
    if (!typing.current) setList([...value]);
  }, [stored]);
  const update = (next: PromptTemplate[]): void => {
    setList(next);
    if (next.every((_, index) => templateError(next, index, commands) === null)) onChange(next);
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
      <span className="text-muted">Type the name in the Prompt box, and the Harness puts the text in its place. Nothing is sent until you send the Prompt.</span>
      {list.map((item, index) => {
        const error = templateError(list, index, commands);
        return (
          <span key={index} role="group" aria-label={`Prompt template ${index + 1}`} className="flex flex-col gap-1.5 rounded-[3px] border border-line p-2.5">
            <span className="flex items-center gap-2">
              <span className="font-mono text-acc2">/</span>
              <input aria-label="Template name" aria-invalid={error !== null} spellCheck={false} className="field h-7 w-56 px-2 font-mono text-[12.5px]" value={item.name} onChange={(event) => edit(index, { name: event.target.value })} />
              <button type="button" aria-label={`Delete /${item.name}`} className="btn btn-plain text-muted" onClick={() => update(list.filter((_, place) => place !== index))}>
                Delete
              </button>
            </span>
            {error !== null && (
              <span role="alert" className="text-red">
                {error}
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
      <button type="button" className="btn btn-secondary self-start" onClick={() => update([...list, { name: '', text: '' }])}>
        Add template
      </button>
    </span>
  );
}

const limitOf = (text: string): number | undefined | null => (text === '' ? undefined : Number.isSafeInteger(Number(text)) && Number(text) >= 1 ? Number(text) : null);

function SubagentLimit({ value, onChange }: { value: number | undefined; onChange(value: number | undefined): void }) {
  const { setText, ...typed } = useTypedText(value === undefined ? '' : String(value), (text) => limitOf(text) === value);
  return (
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

function simple<K extends PageKey>(settings: PageSettings, change: Change, key: K, name: string, control: (value: PageSettings[K], set: (value: PageSettings[K]) => void) => ReactNode): Row {
  return { name, changed: !isDefault(key, settings[key]), reset: () => change(key, undefined), control: control(settings[key], (value) => change(key, value)), setting: key };
}

function flairRows(settings: PageSettings, change: Change, devices: boolean): Row[] {
  const full = { ...defaultSettings, ...settings };
  const without = (flair: Flair) => Object.fromEntries(Object.entries(settings.flairs).filter(([name]) => name !== flair));
  return flairNames.filter((flair) => devices || flair !== 'device' || settings.flairs.device !== undefined).map((flair) => {
    const name = `${flairLabels[flair]} flair`;
    const set = (on: boolean): void => {
      const rest = without(flair);
      change('flairs', { ...rest, [flair]: on });
    };
    return { name, changed: settings.flairs[flair] !== undefined, reset: () => change('flairs', without(flair)), control: <Switch name={name} on={flairOn(full, flair)} onChange={set} /> };
  });
}

const generalRows = (settings: PageSettings, change: Change, general: GeneralFacts): Row[] => [
  {
    name: 'Autostart',
    changed: general.autostart != null && general.autostart !== 'on',
    reset: () => general.onAutostart(true),
    control: (
      <>
        {general.autostart === undefined ? <Wait text="Reading the autostart entry…" /> : <Switch name="Autostart" on={general.autostart === 'on'} onChange={general.onAutostart} />}
        {general.autostart === 'off-in-task-manager' && <span className="text-muted">Turned off in Task Manager</span>}
        {general.autostart === null && <span className="text-muted">Not known</span>}
      </>
    ),
  },
  simple(settings, change, 'riderPath', 'Rider path', (value) => (
    <>
      <span className="max-w-[520px] truncate" title={value ?? general.riderFound ?? undefined}>
        {value ?? general.riderFound ?? 'No rider64.exe found'}
      </span>
      <button type="button" aria-label="Pick rider64.exe" className="btn btn-secondary h-7" onClick={general.onPickRider}>
        Pick…
      </button>
    </>
  )),
  simple(settings, change, 'zoom', 'Zoom', (value, set) => <Select name="Zoom" value={value} choices={zoomSteps.map((step): [Zoom, string] => [step, `${step}%`])} onChange={set} />),
  simple(settings, change, 'panelZoom', 'Panel zooms', (value) => (
    <button type="button" className="btn btn-secondary" disabled={isDefault('panelZoom', value)} onClick={() => change('panelZoom', undefined)}>
      Reset panel zooms
    </button>
  )),
  simple(settings, change, 'listSorts', 'List sorts', (value) => (
    <button type="button" className="btn btn-secondary" disabled={Object.keys(value).length === 0} onClick={() => change('listSorts', undefined)}>
      Reset list sorts
    </button>
  )),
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
  )),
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

const globalChoices = [
  { value: claudeCodeChoice, name: 'Claude Code setting' },
  { value: lastUsedChoice, name: 'Last used' },
];

const defaultRow = (settings: PageSettings, change: Change, general: GeneralFacts, key: 'defaultModel' | 'defaultEffort' | 'defaultPermissionMode', which: DefaultKey, name: string): Row =>
  simple(settings, change, key, name, (value, set) => <DefaultChoice label={name} which={which} value={value} specials={globalChoices} models={general.models ?? noModels} onPick={(next) => set(next as typeof value)} />);

const sections: Section[] = [
  { id: 'general', name: 'General', rows: generalRows },
  {
    id: 'sidebar',
    name: 'Sidebar',
    rows: (settings, change) => sidebarRows(settings, change, true),
  },
  {
    id: 'chat',
    name: 'Chat',
    rows: (settings, change) => [
      simple(settings, change, 'defaultTranscriptView', 'Default Transcript view', (value, set) => (
        <Select name="Default Transcript view" value={value} choices={[['normal', 'Normal'], ['thinking', 'Thinking'], ['verbose', 'Verbose']]} onChange={set} />
      )),
      simple(settings, change, 'proseWidth', 'Prose width', (value, set) => <Select name="Prose width" value={value} choices={[['text', '800 px of text'], ['full', 'Full']]} onChange={set} />),
      simple(settings, change, 'chatWrap', 'Wrap text in a narrow chat', (value, set) => <Switch name="Wrap text in a narrow chat" on={value} onChange={set} />),
      simple(settings, change, 'imagePreviewHeight', 'Image preview height', (value, set) => (
        <Select name="Image preview height" value={value} choices={previewHeights.map((height): [PreviewHeight, string] => [height, `${height} px`])} onChange={set} />
      )),
      simple(settings, change, 'pathPreviews', 'Previews of picture paths', (value, set) => (
        <>
          <Switch name="Previews of picture paths" on={value} onChange={set} />
          <span className="text-muted">Shows a small preview of each picture file that a path names, in the Prompt box and in your sent Prompts. The Prompt sends only the path.</span>
        </>
      )),
      simple(settings, change, 'snippetWrap', 'Wrap long lines in snippets', (value, set) => <Switch name="Wrap long lines in snippets" on={value} onChange={set} />),
      simple(settings, change, 'snippetLineNumbers', 'Line numbers in snippets', (value, set) => <Switch name="Line numbers in snippets" on={value} onChange={set} />),
      simple(settings, change, 'spellCheck', 'Spell check', (value, set) => <Switch name="Spell check" on={value} onChange={set} />),
      simple(settings, change, 'fileLinkPrompt', 'Tell Claude how to name a file', (value, set) => (
        <>
          <Switch name="Tell Claude how to name a file" on={value} onChange={set} />
          <span className="text-muted">Adds these lines to the system prompt of each new and each resumed Session of the Harness, so that the files that Claude names become links. A Session that runs gets the change at its next start. A Session that has Turns can keep its old system prompt until its next compaction.</span>
          <span className="text-muted italic">{fileLinkPrompt}</span>
        </>
      )),
      simple(settings, change, 'harnessCommands', 'Harness commands for Claude', (value, set) => (
        <>
          <Switch name="Harness commands for Claude" on={value} onChange={set} />
          <span className="text-muted">Gives each new and each resumed Session of the Harness the commands /harness:new-session, /harness:find-session, /harness:overseer, /harness:harness-overseer, /harness:crew, and /harness:budget, and the Harness tools new_session, find_sessions, keep_warm, keep_going, move_session, and budget. A Session that runs gets the change at its next start.</span>
        </>
      )),
      simple(settings, change, 'activityPhrases', 'Activity phrases', (value, set) => <PhraseList value={value} onChange={set} onReset={() => change('activityPhrases', undefined)} />),
    ],
  },
  {
    id: 'visuals',
    name: 'Visuals',
    rows: (settings, change) => [
      simple(settings, change, 'tabDesign', 'Tab design', (value, set) => <TabDesignGallery value={value} onChange={set} />),
      simple(settings, change, 'mergeTopBar', 'Merge the top bar into the Tab row', (value, set) => <Switch name="Merge the top bar into the Tab row" on={value} onChange={set} />),
      simple(settings, change, 'spinnerAnimation', 'Spinner animation', (value, set) => <LookGallery name="Spinner animation" looks={liveLooks} value={value} kind="spinner" onChange={set} />),
      simple(settings, change, 'runningDotAnimation', 'Running dot animation', (value, set) => <LookGallery name="Running dot animation" looks={dotLooks} value={value} kind="dot" onChange={set} />),
      simple(settings, change, 'taskbarAnimation', 'Taskbar animation', (value, set) => <LookGallery name="Taskbar animation" looks={taskbarLooks} value={value} kind="taskbar" onChange={set} />),
      simple(settings, change, 'glyphWater', 'Background animation', (value, set) => (
        <>
          <span data-testid="water-preview" className={`relative block h-[200px] w-[600px] max-w-full overflow-hidden rounded-[3px] border border-line ${value ? '' : 'opacity-40'}`}>
            <GlyphWater look={settings.glyphWaterLook} still={!value} />
          </span>
          <Switch name="Background animation" on={value} onChange={set} />
          <span className="text-muted">The field of code characters behind the New Session page, the Starting page, a Session that opens, and an empty search result</span>
        </>
      )),
      simple(settings, change, 'glyphWaterLook', 'Background animation look', (value, set) => <WaterPicker value={value} onChange={set} />),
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
            <span className="text-muted">Shows in place of the Thinking video while a Session has running subagents, in the place that the Thinking video uses, or behind the chat when the Thinking video is Off. While you set no value, it follows the Thinking video: it is off only when the Thinking video is Off.</span>
          </>
        ),
      },
      simple(settings, change, 'thinkingVideoFit', 'Thinking video fit', (value, set) => (
        <Select name="Thinking video fit" value={value} choices={[['fill', 'Fill the area'], ['fit', 'Show the whole clip'], ['width', 'Match the width'], ['height', 'Match the height']]} onChange={set} />
      )),
      simple(settings, change, 'thinkingVideoBacking', 'Thinking video backing', (value, set) => (
        <>
          <Range label="Thinking video backing" min={0} max={100} step={5} value={value} onChange={set} className="w-[240px]" />
          <span data-testid="thinking-video-backing" className="font-mono text-[11.5px] text-muted">{value}%</span>
        </>
      )),
      simple(settings, change, 'thinkingVideoBackingShape', 'Thinking video backing shape', (value, set) => (
        <Select name="Thinking video backing shape" value={value} choices={[['box', 'Box behind each reply'], ['halo', 'Halo around the letters']]} onChange={set} />
      )),
    ],
  },
  { id: 'colors', name: 'Colors', rows: colorRows },
  {
    id: 'new-session',
    name: 'New Session',
    rows: (settings, change, general) => [
      defaultRow(settings, change, general, 'defaultModel', 'model', 'Default model'),
      defaultRow(settings, change, general, 'defaultEffort', 'effort', 'Default effort'),
      defaultRow(settings, change, general, 'defaultPermissionMode', 'permissionMode', 'Default permission mode'),
      simple(settings, change, 'autoCompactWindow', 'Auto-compact window', (value, set) => (
        <>
          <Select name="Auto-compact window" value={value} choices={[...compactChoices, ...(compactChoices.includes(value) ? [] : [value])].map((choice): [CompactWindow, string] => [choice, choice === compactMost ? '1M · full window' : compactLabel(choice)])} onChange={set} />
          <CompactSizeField onPick={set} />
          <span className="text-muted">Each Session that has no value of its own compacts near this size, or near the window of its model when that is smaller. A Session can have its own value: the chip in the Prompt row, the Context Module, and /autocompact set it. Auto lets Claude Code pick the window for the model: on most 1M models it compacts near 400k, for lower usage. 1M · full window compacts near the full window of the model.</span>
        </>
      )),
    ],
  },
  {
    id: 'prompt-templates',
    name: 'Prompt templates',
    rows: (settings, change, general) => [simple(settings, change, 'promptTemplates', 'Prompt templates', (value, set) => <PromptTemplates value={value} commands={general.commands ?? []} onChange={set} />)],
  },
  {
    id: 'subagents',
    name: 'Subagents',
    rows: (settings, change) => [
      simple(settings, change, 'subagentLimit', 'Subagent limit', (value, set) => (
        <>
          <SubagentLimit value={value} onChange={set} />
          <span className="text-muted">{`The count of subagents that one Session runs at once. The Engine refuses an Agent call over the limit. With no value, the Engine uses its own limit, ${engineSubagentLimit} now. Each Engine reads the value at its start, so an Engine that runs keeps its old limit until its next start.`}</span>
        </>
      )),
    ],
  },
  {
    id: 'keep-going',
    name: 'Keep going',
    rows: (settings, change) => [
      simple(settings, change, 'keepGoingMinutes', 'Idle time before a keep-going Prompt', (value, set) => (
        <Select name="Idle time before a keep-going Prompt" value={value} choices={keepGoingMinuteChoices.map((minutes): [number, string] => [minutes, minutes === 1 ? '1 minute' : `${minutes} minutes`])} onChange={set} />
      )),
      simple(settings, change, 'keepGoingPrompt', 'Keep-going Prompt', (value) => <KeepGoingPrompt value={value} onChange={(next) => change('keepGoingPrompt', next)} />),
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
        <>
          <Select name="Time between two Keep warm pings" value={value} choices={keepWarmMinuteChoices.map((minutes): [number, string] => [minutes, `${minutes} minutes`])} onChange={set} />
          <span className="text-muted">The cache lasts 1 hour, and a ping that comes after the hour reads the whole context with no cache, so 55 minutes leaves a safe margin.</span>
        </>
      )),
    ],
  },
  {
    id: 'session-names',
    name: 'Session names',
    rows: (settings, change) => [
      simple(settings, change, 'sessionNames', 'Name a Session that has no name', (value, set) => <Switch name="Name a Session that has no name" on={value} onChange={set} />),
      simple(settings, change, 'sessionNameModel', 'Model for Session names', (value, set) => (
        <Select name="Model for Session names" value={value} disabled={!settings.sessionNames} choices={[['haiku', 'Haiku'], ['sonnet', 'Sonnet'], ['opus', 'Opus']]} onChange={set} />
      )),
    ],
  },
  {
    id: 'terminal',
    name: 'Terminal',
    rows: (settings, change) => [
      simple(settings, change, 'defaultShell', 'Default shell', (value, set) => (
        <Select name="Default shell" value={value} choices={[['powershell', 'Windows PowerShell'], ['git-bash', 'Git Bash'], ['cmd', 'Command Prompt']]} onChange={set} />
      )),
    ],
  },
  {
    id: 'status-rail',
    name: 'Status line and rail',
    rows: (settings, change) => [
      simple(settings, change, 'statusLine', 'Status line layout', () => <span className="text-muted">You change it in place.</span>),
      simple(settings, change, 'statusLineRows', 'Rows of the status line', (value, set) => (
        <>
          <Select name="Rows of the status line" value={value} choices={Array.from({ length: statusRowLimit }, (_, index): [number, string] => [index + 1, index === 0 ? '1 row' : `${index + 1} rows`])} onChange={set} />
          <span className="text-muted">Right-click a Module or an empty slot to add or remove a row there. With fewer rows, the Modules of a removed row move to the free slots of the nearest rows.</span>
        </>
      )),
      simple(settings, change, 'moduleOptions', 'Module options', () => <span className="text-muted">Right-click a Module of the status line.</span>),
      simple(settings, change, 'moduleSizes', 'Module sizes', () => <span className="text-muted">Right-click a Module of the status line and pick a size.</span>),
      {
        name: 'Rail layout',
        changed: !isDefault('railLayout', settings.railLayout) || settings.railTree !== undefined,
        reset: () => {
          change('railTree', undefined);
          change('railLayout', undefined);
        },
        control: <span className="text-muted">You change it in place.</span>,
      },
    ],
  },
  { id: 'search', name: 'Search', rows: (settings, change, general) => [{ name: 'Rebuild index', changed: false, reset: () => {}, control: <RebuildIndex onRebuild={general.onRebuildIndex} /> }, ...agentSearchRows(settings, change, general.models ?? noModels)] },
  { id: 'devices', name: 'Devices', names: deviceSettingNames },
  { id: 'windows', name: 'Windows' },
  { id: 'keys', name: 'Keys' },
  { id: 'extensions', name: 'Extensions' },
  { id: 'updates', name: 'Updates', names: ['Updates', 'Check for updates', 'Check at startup', 'Update now', 'Version', 'Show the screen facts'] },
  { id: 'builds', name: 'Builds' },
  { id: 'engine', name: 'Engine' },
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
      <table aria-label="Engine" className="w-full max-w-2xl text-left">
        <tbody>
          <tr aria-label="Account">
            <th className="w-[min(14rem,40%)] py-1 font-normal text-muted">Account</th>
            <td className="py-1">
              <span className="flex items-center gap-2">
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
              <th className="w-[min(14rem,40%)] py-1 font-normal text-muted">{name}</th>
              <td className="py-1">{text}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <div className="flex gap-2">
        <button type="button" className="btn btn-secondary" onClick={() => onDialog('logout')}>
          Sign out
        </button>
        <button type="button" aria-label="Claude Code /config" className="btn btn-secondary" onClick={() => onDialog('config')}>
          /config
        </button>
      </div>
      <p className="text-[12.5px] text-muted">The Harness reads these Claude Code settings and writes none. Account comes from claude auth status. Sign in, Sign out, and /config run in the terminal pane.</p>
    </div>
  );
}

function SettingRow({ row }: { row: Row }) {
  const picked = use(PickedSettings);
  const changed = picked !== null && row.setting !== undefined ? picked.includes(row.setting) : row.changed;
  return (
    <div role="group" aria-label={row.name} data-changed={String(changed)} className={`@container border-l-2 py-1.5 pl-3 ${changed ? 'border-acc' : 'border-transparent'}`}>
      <div className="setting-row">
        <span className="setting-label">{row.name}</span>
        <span className="setting-control">{row.control}</span>
        {changed && (
          <button type="button" aria-label={`Reset ${row.name}`} className="setting-reset btn btn-plain text-muted" onClick={row.reset}>
            Reset
          </button>
        )}
      </div>
    </div>
  );
}

const terminalText = (rule: TerminalRule | undefined): string => (rule === undefined ? '' : rule === 'kept' ? 'Kept' : rule === 'program' ? 'To the program' : rule.title);

const keyColumns = ['key', 'action', 'terminal'];

function KeyTable({ name, head, rows }: { name: string; head: string[]; rows: string[][] }) {
  const sorted = sortRows(rows, useListSort('settings.keys'), Object.fromEntries(keyColumns.map((id, column) => [id, (row: string[]) => row[column] ?? null])));
  return (
    <table aria-label={name} className="w-full table-fixed text-left">
      <caption className="type-module-title py-2 text-left">{name}</caption>
      <thead className="text-muted">
        <tr>
          {head.map((cell, column) => (
            <SortHeader key={cell} list="settings.keys" column={keyColumns[column] ?? cell} className={`font-normal ${column === 0 ? 'w-[min(16rem,32%)]' : column === 2 ? 'w-[min(18rem,32%)]' : ''}`}>
              {cell}
            </SortHeader>
          ))}
        </tr>
      </thead>
      <tbody>
        {sorted.map((row, index) => (
          <tr key={index}>
            {row.map((cell, column) => (
              <td key={column} className="pr-4">
                {cell}
              </td>
            ))}
          </tr>
        ))}
      </tbody>
    </table>
  );
}

function Keys({ rows }: { rows: readonly KeyRow[] }) {
  const places = [...new Set(mouseRows.map((row) => row.place))];
  return (
    <div className="flex flex-col gap-4">
      {contexts.flatMap((context) => {
        const inContext = rows.filter((row) => row.context === context);
        if (inContext.length === 0) return [];
        const whole = context === 'Whole window';
        return [
          <KeyTable
            key={context}
            name={context}
            head={whole ? ['Key', 'Action', 'In a Terminal'] : ['Key', 'Action']}
            rows={inContext.map((row) => [`${row.keys.join(', ')}${row.alone === true ? ' (a window with only this page)' : ''}`, row.title, ...(whole ? [terminalText(row.terminal)] : [])])}
          />,
        ];
      })}
      {places.map((place) => (
        <KeyTable key={place} name={`Mouse: ${place}`} head={['Click', 'Action']} rows={mouseRows.filter((row) => row.place === place).map((row) => [row.click, row.action])} />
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

const commitText = (version: VersionView): string => `${version.commit.slice(0, 7)} from ${new Date(version.date).toLocaleString()}`;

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

export const updateNowText = 'Update now downloads the new version, builds it, and switches to it. The window reloads or restarts, and Sessions keep working. A change of the Session host restarts all parts when no Session is busy.';

export function runningVersion({ builds, update }: BuildsView): string {
  const current = builds.find((build) => build.current);
  return update?.version != null && (current === undefined || current.commit === update.version.commit) ? versionText(update.version) : current === undefined ? 'unknown' : `${current.commit.slice(0, 7)}, built ${new Date(current.time).toLocaleString()}`;
}

const updateCheckLabels: Record<UpdateCheckPeriod, string> = { day: 'Every 24 hours', week: 'Every week', month: 'Every month', never: 'Never' };

function Updates({ view, settings, change, onUpdate, onCheck }: { view: BuildsView; settings: PageSettings; change: Change; onUpdate(): void; onCheck(): void }) {
  const { running } = view;
  const update: UpdateState = view.update ?? { available: false, running: false, checkedAt: null, last: null };
  const version = runningVersion(view);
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
        <SettingRow row={simple(settings, change, 'updateCheck', 'Check for updates', (value, set) => <Select name="Check for updates" value={value} choices={updateChecks.map((period): [UpdateCheckPeriod, string] => [period, updateCheckLabels[period]])} onChange={set} />)} />
        <SettingRow row={simple(settings, change, 'updateCheckAtStart', 'Check at startup', (value, set) => <Switch name="Check at startup" on={value} onChange={set} />)} />
      </section>
      <section aria-label="Version" className="flex flex-col gap-1">
        <p data-testid="version-text" onClick={tapVersion}>
          Version: {version}.
        </p>
        <SettingRow row={simple(settings, change, 'screenFacts', 'Show the screen facts', (value, set) => <Switch name="Show the screen facts" on={value} onChange={set} />)} />
        <p className="text-muted">{update.channel != null ? `Updates come from ${sourceText(update.channel)}.` : 'Updates come from the git remote of the folder that the Harness was built from.'}</p>
        {update.channel != null && commitsText(update.channel) !== null && <p className="text-muted">{commitsText(update.channel)}</p>}
      </section>
      <section aria-label="Check" className="flex flex-col gap-1">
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
        <p className="text-muted">{update.checkedAt === null ? 'No check yet.' : `Last check: ${new Date(update.checkedAt).toLocaleString()}.`}</p>
        <div className="flex gap-2">
          <BusyButton busy={checking} busyText="Checking…" className="btn btn-secondary" disabled={update.running} onClick={onCheck}>
            Check for updates
          </BusyButton>
          <BusyButton busy={update.running} busyText={update.step != null ? `Updating: ${stepNames[update.step]}…` : 'Updating…'} className="btn btn-primary" disabled={!update.available || running !== null || checking} onClick={onUpdate}>
            Update now
          </BusyButton>
        </div>
        <p className="text-muted">{updateNowText}</p>
      </section>
      {update.last !== null && (
        <section aria-label="Last update" className="flex flex-col gap-1">
          <h3 className="text-muted">Last update</h3>
          {update.last.ok ? <p>{update.last.text}</p> :<pre className="max-h-48 overflow-auto rounded border border-line2 p-2 text-xs text-acc">{update.last.text}</pre>}
        </section>
      )}
    </div>
  );
}

function Builds({ view, onApply, onRollBack }: { view: BuildsView; onApply(build: number): void; onRollBack(): void }) {
  const { builds, last, running } = view;
  const lastGood = builds.find((build) => build.lastGood);
  const sorted = sortRows(builds, useListSort('settings.builds'), Object.fromEntries(buildColumns.map(([id, , , value]) => [id, value])));
  return (
    <div className="flex flex-col gap-3">
      {running !== null && <Wait text={running === 'roll-back' ? 'Roll back runs.' : `Build ${running} is being applied.`} delay={0} className="text-acc" />}
      {last !== null && (
        <section aria-label="Last apply" className="flex flex-col gap-1">
          <h3 className="text-muted">Last apply</h3>
          <p>{last.ok ? `Build ${last.build} runs.` : `Build ${last.build} failed: ${last.error ?? 'no error text'} Build ${last.running} runs again.`}</p>
          {!last.ok && last.log !== '' && <pre className="max-h-48 overflow-auto rounded border border-line2 p-2 text-xs text-muted">{last.log}</pre>}
        </section>
      )}
      {lastGood !== undefined && (
        <BusyButton busy={running === 'roll-back'} busyText="Rolling back…" className="btn btn-secondary self-start" disabled={running !== null} onClick={onRollBack}>
          Roll back to build {lastGood.number}
        </BusyButton>
      )}
      <table aria-label="Builds" className="w-full text-left">
        <thead className="text-muted">
          <tr>
            {buildColumns.map(([id, name, first]) => (
              <SortHeader key={id} list="settings.builds" column={id} first={first} className="pr-4 font-normal">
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
              <td className="pr-4">{new Date(build.time).toLocaleString()}</td>
              <td className={`pr-4 ${build.state === 'failed' ? 'text-acc' : ''}`}>{build.state === 'failed' ? 'Failed' : 'Good'}</td>
              <td className="pr-4 text-muted">{markOf(build)}</td>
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
  builtIn?: ReadonlyArray<{ name: string; server: boolean }>;
  onRestart?(parts: Array<'window' | 'server'>): void;
  onRebuildIndex?(): void;
  windows?: ReactNode;
  devices?: ReactNode;
  picked?: readonly string[];
};

function ExtensionSwitches({ settings, builtIn, onChange, onRestart }: { settings: PageSettings; builtIn: ReadonlyArray<{ name: string; server: boolean }>; onChange: Change; onRestart(parts: Array<'window' | 'server'>): void }) {
  const [needs, setNeeds] = useState<'window' | 'server' | null>(null);
  const set = (name: string, on: boolean, server: boolean): void => {
    const rest = Object.fromEntries(Object.entries(settings.extensions).filter(([other]) => other !== name));
    const next = on ? rest : { ...rest, [name]: false };
    onChange('extensions', Object.keys(next).length === 0 ? undefined : next);
    setNeeds(server || needs === 'server' ? 'server' : 'window');
  };
  return (
    <div className="flex flex-col gap-1">
      {needs !== null && (
        <div role="status" className="flex items-center gap-3 pb-2">
          <span>{needs === 'server' ? 'Restart the engine server and reload the window to apply the change.' : 'Reload the window to apply the change.'}</span>
          <button type="button" className="btn btn-secondary" onClick={() => onRestart(needs === 'server' ? ['window', 'server'] : ['window'])}>
            {needs === 'server' ? 'Restart now' : 'Reload window'}
          </button>
        </div>
      )}
      {builtIn.map((extension) => (
        <div key={extension.name} role="group" aria-label={extension.name} className="flex items-center gap-3 py-1.5 pl-3">
          <span className="min-w-48">{extension.name}</span>
          <Switch name={extension.name} on={settings.extensions[extension.name] !== false} onChange={(on) => set(extension.name, on, extension.server)} />
        </div>
      ))}
    </div>
  );
}

const localSections: ReadonlySet<string> = new Set(['windows', 'updates', 'builds']);

export function SettingsPage({ settings, rows, builds, extensionSections, section, onSection, onChange, onApply, onRollBack, onUpdate = () => {}, onUpdateCheck = () => {}, engine = null, account = null, accountRound = 0, onAccountRead = () => {}, onDialog = () => {}, general: generalFacts = noGeneral, builtIn = [], onRestart = () => {}, onRebuildIndex = () => {}, windows = null, devices = null, picked }: PageProps) {
  const general = { ...generalFacts, onRebuildIndex };
  const [filter, setFilter] = useState('');
  const searchBox = useSearchBox();
  const all: Section[] = [...sections.filter((item) => item.rows !== undefined), ...extensionSections.map((extension) => ({ id: extension.id, name: extension.title, extension })), ...sections.filter((item) => item.rows === undefined)].filter((item) => remote === null || !localSections.has(item.id));
  const open = all.find((item) => item.id === (section === 'animations' ? 'visuals' : section)) ?? all[0];
  const query = filter.trim().toLowerCase();
  const shown =
    query === ''
      ? [{ section: open, rows: open?.rows?.(settings, onChange, general) ?? [] }]
      : all.flatMap((item) => {
          if (item.extension !== undefined) return item.extension.names.some((name) => name.toLowerCase().includes(query)) ? [{ section: item, rows: [] }] : [];
          if (item.names !== undefined) return item.names.some((name) => name.toLowerCase().includes(query)) ? [{ section: item, rows: [] }] : [];
          const found = (item.rows?.(settings, onChange, general) ?? []).filter((row) => row.name.toLowerCase().includes(query));
          return found.length === 0 ? [] : [{ section: item, rows: found }];
        });
  return (
    <PickedSettings value={picked ?? null}>
    <div className="@container/settings flex min-h-0 flex-1 flex-col">
      <h1 className="p-6 pb-3 text-[15px] font-semibold">Settings</h1>
      <div className="px-6 pb-3">
        <input ref={searchBox} type="search" aria-label="Filter settings" placeholder="Filter settings" className="chip w-72" value={filter} onChange={(event) => setFilter(event.target.value)} />
      </div>
      <div className="flex min-h-0 flex-1 gap-6 px-6 pb-6 @max-[40rem]/settings:flex-col @max-[40rem]/settings:gap-3">
        <span className="hidden @max-[40rem]/settings:block">
          <Choice
            label="Section"
            value={query === '' ? (open?.id ?? '') : ''}
            options={all.map((item) => ({ value: item.id, label: item.name }))}
            onChange={(id) => {
              setFilter('');
              onSection(id);
            }}
          />
        </span>
        <nav aria-label="Sections" className="flex w-44 flex-none flex-col gap-1 @max-[40rem]/settings:hidden">
          {all.map((item) => (
            <button
              key={item.id}
              type="button"
              aria-current={query === '' && item === open ? 'page' : undefined}
              className={`btn justify-start ${query === '' && item === open ? 'edge' : 'btn-plain'}`}
              onClick={() => {
                setFilter('');
                onSection(item.id);
              }}
            >
              {item.name}
            </button>
          ))}
        </nav>
        <div className="settings-body flex min-w-0 flex-1 flex-col gap-4 overflow-y-auto">
          {shown.length === 0 && <p className="text-muted">No setting matches the filter.</p>}
          {shown.map(({ section: item, rows: found }) =>
            item === undefined ? null : (
              <section key={item.id} className="flex flex-col gap-1">
                <h2 className="pb-2 text-[13px] font-semibold">{item.name}</h2>
                {item.extension !== undefined ? (
                  <ExtensionSection section={item.extension} />
                ) : item.id === 'engine' && query === '' ? (
                  <Engine facts={engine} account={account} accountRound={accountRound} onAccountRead={onAccountRead} onDialog={onDialog} />
                ) : item.id === 'windows' && query === '' ? (
                  windows
                ) : item.id === 'devices' ? (
                  devices
                ) : item.id === 'keys' && query === '' ? (
                  <Keys rows={rows} />
                ) : item.id === 'extensions' && query === '' ? (
                  <ExtensionSwitches settings={settings} builtIn={builtIn} onChange={onChange} onRestart={onRestart} />
                ) : item.id === 'updates' ? (
                  <Updates view={builds} settings={settings} change={onChange} onUpdate={onUpdate} onCheck={onUpdateCheck} />
                ) : item.id === 'builds' && query === '' ? (
                  <Builds view={builds} onApply={onApply} onRollBack={onRollBack} />
                ) : (
                  found.map((row) => <SettingRow key={row.name} row={row} />)
                )}
              </section>
            ),
          )}
        </div>
      </div>
    </div>
    </PickedSettings>
  );
}
