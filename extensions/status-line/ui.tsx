import { createContext, Fragment, use, useEffect, useState, type ComponentType, type CSSProperties, type ReactNode } from 'react';
import { defineUi, resetTime, stamp, type MenuEntry, type ModuleProps } from '@harness/extension-api';
import { countNames, countOption, countsOf, countWords, formatClock, formatCost, formatDuration, formatPercent, formatTokens, formatWindow, formatWords, shortCountNames, shortDuration } from './format.ts';
import { shared, usageViews, type LimitReading, type UsageView } from './shared.ts';

const dash = '—';
const gib = 1024 ** 3;

const Low = createContext(false);

function Icon({ path, raised = false, low = false }: { path: string; raised?: boolean; low?: boolean }) {
  if (use(Low) && !low) return null;
  return (
    <span className={raised ? 'slot-icon slot-icon-raised' : 'slot-icon'} aria-hidden="true">
      <svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
        <path d={path} />
      </svg>
    </span>
  );
}

const Tall = createContext(false);

const fit = (tall: boolean): string => (tall ? 'line-clamp-2 break-words' : 'truncate');

const bigValue = (tall: boolean): string => (tall ? 'text-lg' : '');

const sized = (Module: ComponentType<ModuleProps>) =>
  function Sized(props: ModuleProps) {
    return (
      <Tall value={props.size?.height === 2}>
        <Low value={props.size?.low === true}>
          <Module {...props} />
        </Low>
      </Tall>
    );
  };

const penPath = 'M12 20h9M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4Z';
const branchPath = 'M6 3v12M18 9a3 3 0 1 0 0-6 3 3 0 0 0 0 6ZM6 21a3 3 0 1 0 0-6 3 3 0 0 0 0 6ZM18 9a9 9 0 0 1-9 9';
const memoryPath = 'M6 19v2M10 19v2M14 19v2M18 19v2M4 7h16v12H4ZM8 11h2M14 11h2';
const costPath = 'M12 2v20M17 5H9.5a3.5 3.5 0 0 0 0 7h5a3.5 3.5 0 0 1 0 7H6';
const wordsPath = 'M4 7V4h16v3M9 20h6M12 4v16';
const charactersPath = 'M3 19 8 5l5 14M4.8 14h6.4M15 12.5a3 3 0 0 1 6 0V19M21 15.5a3 3 0 1 1-3-3h3';
const clockPath = 'M12 6v6l4 2M12 22a10 10 0 1 0 0-20 10 10 0 0 0 0 20Z';
const gaugePath = 'M12 14l4-4M3.3 19a10 10 0 1 1 17.4 0';
const tokensPath = 'M4 6h16M4 12h16M4 18h10';
const modelPath = 'M9 3v2M15 3v2M9 19v2M15 19v2M3 9h2M3 15h2M19 9h2M19 15h2M6 6h12v12H6ZM10 10h4v4h-4Z';
const contextPath = 'M12 3 3 8l9 5 9-5ZM3 13l9 5 9-5';

const day = 86_400_000;

const leftOf = (resetsAt: number, now: number): string => {
  const left = resetsAt - now;
  return formatDuration(left >= day ? left - (left % 3_600_000) : left);
};

function forecastOf(reading: LimitReading, now: number): string | null {
  if (reading.percent >= 100) return 'Limit reached';
  if (reading.forecast === null) return null;
  if (reading.forecast.reachesAt === null) return `Forecast ${formatPercent(reading.forecast.percentAtReset)} at the reset`;
  return reading.forecast.reachesAt > now ? `Reaches the limit at ${stamp(reading.forecast.reachesAt, now)}` : null;
}

const limitTitle = (reading: LimitReading, now: number): string =>
  [`As of ${stamp(reading.asOf, now)}`, reading.resetsAt === null ? null : `Resets ${stamp(reading.resetsAt, now)}`, forecastOf(reading, now)].filter((line) => line !== null).join('\n');

function useNow(everyMs: number, on = true): number {
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    if (!on) return;
    const timer = setInterval(() => setNow(Date.now()), everyMs);
    return () => clearInterval(timer);
  }, [everyMs, on]);
  return now;
}

function BranchName({ name, low = false }: { name: string; low?: boolean }) {
  const at = name.lastIndexOf('/');
  const cut = 'line-clamp-1 break-all whitespace-normal';
  if (at <= 0) return <span className={`min-w-0 ${cut}`}>{name}</span>;
  return (
    <>
      <span className={`min-w-[1ch] ${low ? 'text-right' : ''} ${cut}`}>{name.slice(0, at)}</span>
      <span className={`max-w-[calc(100%-1ch)] flex-none ${cut}`}>{name.slice(at)}</span>
    </>
  );
}

export default defineUi(shared, (api) => {
  const waiting = <api.Wait text="Reading…" className="min-h-0 text-inherit" />;

  function Label({ forms }: { forms: readonly string[] }) {
    const tall = use(Tall);
    if (use(Low)) return null;
    return tall ? <span className="type-status-label line-clamp-2 break-words">{forms[0]}</span> : <api.FitText forms={forms} className="type-status-label" />;
  }

  const Value = ({ least = 0, tight = least, children }: { least?: number; tight?: number; children: ReactNode }) => (
    <span className="type-status-value" style={least === 0 ? undefined : ({ '--least': `${least}ch`, '--least-tight': `${tight}ch` } as CSSProperties)}>
      {children}
    </span>
  );

  const ToStats = ({ children }: { children: ReactNode }) => (
    <button type="button" className="flex min-w-0 flex-1 items-center gap-2.5 text-left" onClick={() => void api.runCommand('stats.open')}>
      {children}
    </button>
  );

  const Name = ({ children }: { children: string }) => <span className="status-name">{children}</span>;

  function Text({ label, value, title, brief }: { label: string | readonly string[]; value: ReactNode | readonly string[]; title?: string; brief?: ReactNode }) {
    const tall = use(Tall);
    const low = use(Low);
    const forms = Array.isArray(value) ? (value as readonly string[]) : null;
    const names = typeof label === 'string' ? [label] : label;
    if (low) {
      const none = value === waiting || value === dash || forms?.[0] === dash;
      return (
        <span className="status-brief" data-hover={title ?? names[0]} data-none={none ? '' : undefined}>
          {!none &&
            (brief ?? (
              <>
                <Name>{names.at(-1) ?? ''}</Name>
                <Value>{forms === null ? value : forms.at(-1)}</Value>
              </>
            ))}
        </span>
      );
    }
    return (
      <span className="flex min-w-0 flex-1 flex-col" data-hover={title}>
        <Label forms={names} />
        {forms === null || tall ? <span className={`type-status-value ${fit(tall)} ${bigValue(tall)}`}>{forms === null ? value : forms[0]}</span> : <api.FitText forms={forms} className="type-status-value" />}
      </span>
    );
  }

  function MeterRow({ name, percent, forms, blank }: { name: string; percent: number; forms: readonly string[]; blank?: string }) {
    const tall = use(Tall);
    if (use(Low)) {
      return (
        <span className="status-brief">
          <Name>{name}</Name>
          <span role="meter" aria-label={name} aria-valuemin={0} aria-valuemax={100} aria-valuenow={percent} className="meter">
            <span className="meter-fill" style={{ width: `${Math.min(100, Math.max(0, percent))}%` }} />
          </span>
          <span className="type-status-value min-w-[3ch]">{blank ?? formatPercent(percent)}</span>
        </span>
      );
    }
    return (
      <api.FitRow
        label={
          <span role="meter" aria-label={name} aria-valuemin={0} aria-valuemax={100} aria-valuenow={percent} className="meter min-w-0 shrink self-center">
            <span className="meter-fill" style={{ width: `${Math.min(100, Math.max(0, percent))}%` }} />
          </span>
        }
        labelClassName="flex min-w-0 items-center"
        labelLeast={24}
        start
        forms={forms}
        valueClassName={`type-status-value ${bigValue(tall)}`}
      />
    );
  }

  function SessionModule({ sessionId }: ModuleProps) {
    const session = api.useData('session', sessionId);
    const name = session?.name ?? null;
    const folder = session?.folder ?? null;
    const guard = api.useGuard(sessionId)('rename');
    const [edit, setEdit] = useState<{ text: string; error: string | null } | null>(null);
    const tall = use(Tall);
    const low = use(Low);
    async function save(): Promise<void> {
      if (sessionId === null || edit === null) return;
      const error = await api.renameSession(sessionId, edit.text);
      setEdit(error === null ? null : { text: edit.text, error });
    }
    return (
      <>
        <button type="button" aria-label="Rename" title={guard.on ? 'Rename' : guard.reason} disabled={sessionId === null || !guard.on} className="reach" onClick={() => setEdit({ text: name ?? '', error: null })}>
          <Icon path={penPath} raised low />
        </button>
        <span className={`flex min-w-0 flex-1 flex-col ${low ? 'status-grow' : '@container'}`} data-none={low && name === null ? '' : undefined} data-hover={name === null ? undefined : `${name}\n${folder ?? ''}`}>
          <span className={`type-status-label min-w-0 whitespace-pre ${low ? 'hidden' : 'flex'}`}>
            {folder === null ? (
              'Session'
            ) : (
              <>
                Session<span className="@max-[78px]:hidden"> · </span>
                <button type="button" aria-label="Path menu of the Session folder" className="reach flex min-w-0 hover:text-text @max-[78px]:hidden" onClick={(event) => api.openPathMenu(folder, { sessionId, at: { x: event.clientX, y: event.clientY } })}>
                  <span className="truncate normal-case [direction:rtl]">
                    <bdi dir="ltr">{folder}</bdi>
                  </span>
                </button>
              </>
            )}
          </span>
          {edit === null ? (
            <span className={`${fit(tall)} font-semibold ${low ? 'text-sm' : 'text-base'}`}>{session === undefined && sessionId !== null ? waiting : (name ?? dash)}</span>
          ) : (
            <input
              aria-label="Session name"
              autoFocus
              value={edit.text}
              title={edit.error ?? undefined}
              onChange={(event) => setEdit({ text: event.target.value, error: null })}
              onKeyDown={(event) => {
                if (event.key === 'Enter') void save();
                if (event.key === 'Escape') setEdit(null);
              }}
              onBlur={() => setEdit(null)}
              className={`min-w-0 bg-transparent text-base font-semibold outline-none ${edit.error === null ? '' : 'text-red'}`}
            />
          )}
        </span>
      </>
    );
  }

  function GitModule({ sessionId }: ModuleProps) {
    const git = api.useData('git', sessionId);
    const tall = use(Tall);
    const low = use(Low);
    if (git === undefined || git === null || sessionId === null) return <><Icon path={branchPath} /><Text label="Git" value={git === undefined && sessionId !== null ? waiting : dash} /></>;
    const place = git.branch ?? git.commit ?? dash;
    const lines = `+${git.added} −${git.removed}`;
    const value = `${place} ${lines}`;
    const label = `Git · worktree ${git.worktree ?? 'main'}`;
    async function open(): Promise<void> {
      if (sessionId === null || (await api.runCommand('git.local-changes', { sessionId }))) return;
      if (await api.runCommand('diff-review.uncommitted', { sessionId })) api.openSession(sessionId);
    }
    return (
      <button type="button" aria-label={`Git ${value}`} className={`flex min-w-0 flex-1 items-center text-left ${low ? 'gap-1.5' : 'gap-2.5'}`} data-hover={`${label}\n${value}`} onClick={() => void open()}>
        <Icon path={branchPath} low />
        {low ? (
          <span className="status-brief status-grow status-least min-w-0 flex-1">
            <span className="type-status-value flex" style={{ minWidth: `calc(${Math.min(place.length, 6)}ch + 1px)` }}>
              <BranchName name={place} low />
            </span>
            <Name>{lines}</Name>
          </span>
        ) : (
        <span className="flex min-w-0 flex-1 flex-col">
          <Label forms={[label, 'Git']} />
          <api.FitRow start label={<BranchName name={place} />} labelClassName={`type-status-value flex min-w-0 ${bigValue(tall)}`} labelLeast={44} forms={[lines]} valueClassName={`type-status-value ${bigValue(tall)}`} />
        </span>
        )}
      </button>
    );
  }

  function MemoryModule() {
    const { pcs, peers, marks } = api.usePcPick(api.useSetting('memoryPcs'), 'session');
    const own = api.useData('memory');
    const answers = api.usePeerData('memory', peers);
    const rows = pcs.map((pc) => {
      const answer = answers.find((item) => item.device === pc.deviceId);
      const text = answer?.state === 'missing' ? answer.text : null;
      const memory = pc.here ? own : answer?.state === 'ok' ? answer.value : undefined;
      const used = memory === undefined ? '' : (memory.used / gib).toFixed(1);
      const total = memory === undefined ? '' : (memory.total / gib).toFixed(1);
      return { pc, text, known: memory !== undefined, forms: memory === undefined ? [text === null ? '…' : dash] : [`${used}G / ${total}G`, `${used}/${total}G`, formatPercent((memory.used / memory.total) * 100)] };
    });
    const live = rows.filter(({ text }) => text === null);
    const items = live.length > 0 ? live : rows;
    const forms = rows[0]?.forms ?? [dash];
    return (
      <>
        <Icon path={memoryPath} />
        {marks ? (
          <Text
            label="Memory"
            value={<api.FitPcs items={items} />}
            title={['Memory', ...rows.map(({ pc, text, forms }) => text ?? `${pc.name}: ${forms[0]}`)].join('\n')}
            brief={
              <>
                <Name>Memory</Name>
                <api.FitPcs items={items.map(({ pc, forms }) => ({ pc, forms: forms.slice(-1) }))} valueClassName="type-status-value" />
              </>
            }
          />
        ) : (
          <Text label="Memory" value={rows[0]?.known === true ? forms : waiting} title={`Memory ${forms[0]}`} />
        )}
      </>
    );
  }

  function CostModule({ sessionId }: ModuleProps) {
    const totals = api.useData('totals', sessionId);
    const shown = totals !== undefined && totals !== null && sessionId !== null;
    const value = shown ? formatCost(totals.cost) : dash;
    return (
      <ToStats>
        <Icon path={costPath} />
        <Text label="Cost" value={totals === undefined && sessionId !== null ? waiting : shown ? [value, `$${Math.round(totals.cost)}`] : value} title={`Cost ${value} at API prices`} brief={<Value least={6}>{value}</Value>} />
      </ToStats>
    );
  }

  function TokensModule({ sessionId }: ModuleProps) {
    const totals = api.useData('totals', sessionId);
    const shown = totals !== undefined && totals !== null && sessionId !== null;
    const label = shown ? `Tokens · in ${formatTokens(totals.input)} · out ${formatTokens(totals.output)} · cached ${formatTokens(totals.cached)}` : 'Tokens';
    const labels = shown ? [label, `Tokens · in ${formatTokens(totals.input)} · out ${formatTokens(totals.output)}`, 'Tokens'] : [label];
    const total = shown ? formatTokens(totals.total) : dash;
    const value = shown ? `${total} total` : dash;
    return (
      <ToStats>
        <Icon path={tokensPath} />
        <Text label={labels} value={totals === undefined && sessionId !== null ? waiting : [value, total]} title={`${label}\n${value}`} brief={<><Name>Tokens</Name><Value least={6}>{total}</Value></>} />
      </ToStats>
    );
  }

  function CountModule({ sessionId, options, unit, icon }: ModuleProps & { unit: 'words' | 'chars'; icon: string }) {
    const totals = api.useData('totals', sessionId);
    const on = countsOf(options?.count);
    const one = on.length === 1 ? on[0] : undefined;
    const name = unit === 'words' ? 'Words' : 'Characters';
    const label = one === undefined ? `${unit === 'words' ? name : 'Chars'} · ${on.map((count) => shortCountNames[count]).join('/')}` : one === 'all' ? name : `${name} · ${countNames[one]}`;
    const shown = totals !== undefined && totals !== null && sessionId !== null;
    const amount = (count: (typeof on)[number]): string => (shown ? formatTokens(countWords(totals.words, count)[unit]) : dash);
    const forms = !shown ? [dash] : one === undefined ? [on.map(amount).join(' · '), on.map(amount).join('·'), amount(on.at(-1) ?? 'all')] : [`${amount(one)} ${unit === 'words' ? 'words' : 'characters'}`, amount(one)];
    const brief =
      one === undefined
        ? on.map((count, at) => (
            <Fragment key={count}>
              {at === 0 ? '' : ' · '}
              <span className="status-wide">{`${shortCountNames[count]} `}</span>
              {amount(count)}
            </Fragment>
          ))
        : amount(one);
    const least = one === undefined ? on.reduce((sum, count) => sum + shortCountNames[count].length + 8, -3) : 6;
    const tight = one === undefined ? on.length * 8 - 3 : 6;
    return (
      <ToStats>
        <Icon path={icon} />
        <Text label={[label, unit === 'words' ? name : 'Chars']} value={totals === undefined && sessionId !== null ? waiting : forms} title={shown ? `${label}\n${formatWords(totals.words)}` : label} brief={<><Name>{unit === 'words' ? name : 'Chars'}</Name><Value least={least} tight={tight}>{brief}</Value></>} />
      </ToStats>
    );
  }

  function ClockModule({ sessionId }: ModuleProps) {
    const totals = api.useData('totals', sessionId);
    const running = totals !== undefined && totals !== null && totals.running;
    const now = useNow(1000, running);
    const value = totals === undefined || totals === null || sessionId === null ? dash : formatClock(totals.workMs + (running ? Math.max(0, now - totals.at) : 0));
    return (
      <>
        <Icon path={clockPath} low />
        <Text label={['Session clock', 'Clock']} value={totals === undefined && sessionId !== null ? waiting : [value, shortDuration(value)]} title={`Session clock ${value}`} brief={<Value least={6}>{value}</Value>} />
      </>
    );
  }

  function ModelModule({ sessionId }: ModuleProps) {
    const context = api.useData('context', sessionId);
    const value = context === undefined || context === null || context.modelName === null ? dash : [context.modelName, context.effort, context.fast ? 'fast' : null].filter((part) => part !== null).join(' ');
    return (
      <>
        <Icon path={modelPath} />
        <Text label="Model" value={context === undefined && sessionId !== null ? waiting : [value, context?.modelName ?? value]} title={`Model\n${value}`} brief={<Value>{value}</Value>} />
      </>
    );
  }

  function ContextModule({ sessionId }: ModuleProps) {
    const context = api.useData('context', sessionId);
    const low = use(Low);
    if (context === undefined || context === null || context.length === null || context.percent === null || sessionId === null) {
      if (low && sessionId !== null) return <MeterRow name="Context" percent={0} forms={[]} blank={context === undefined ? '…' : dash} />;
      return (
        <>
          <Icon path={contextPath} />
          <Text label="Context" value={context === undefined && sessionId !== null ? waiting : dash} />
        </>
      );
    }
    const windowText = formatWindow(context.window);
    const percent = `${context.percent.toFixed(1)}%`.padStart(6, ' ');
    const value = `${context.percent.toFixed(1)}% ${formatWindow(context.length)} / ${windowText}`.padStart(14 + windowText.length, ' ');
    const shownValue = value.trim().replace(/\s+/g, ' ');
    const usable = context.usable === null || context.point === null ? null : `${context.usable.toFixed(1)}% of ${formatWindow(context.point)} usable`;
    const labels = usable === null ? ['Context'] : [`Context · ${usable}`, `Context · ${context.usable?.toFixed(1)}% usable`, 'Context'];
    const hover = [`Context: ${formatTokens(context.length)} of ${formatWindow(context.window)} tokens (${context.percent.toFixed(1)}%)`, usable === null ? null : `${usable}: the Session compacts at ${formatWindow(context.point ?? 0)}`].filter((line) => line !== null).join('\n');
    async function open(): Promise<void> {
      if (sessionId !== null && (await api.runCommand('session-rail.context', { sessionId }))) api.openSession(sessionId);
    }
    return (
      <button type="button" aria-label={`Context ${shownValue}`} className="flex min-w-0 flex-1 items-center gap-2.5 text-left" data-hover={hover} onClick={() => void open()}>
        <Icon path={contextPath} />
        <span className="flex min-w-0 flex-1 flex-col">
          <Label forms={labels} />
          <MeterRow name="Context" percent={context.percent} forms={[value, percent]} />
        </span>
      </button>
    );
  }

  function LimitModule({ limit, short }: { limit: string; short: string }) {
    const limits = api.useData('limits');
    const reading = limits?.find((item) => item.limit === limit);
    const failedAt = api.useData('usageRun')?.failedAt ?? null;
    const now = useNow(60_000);
    const low = use(Low);
    if (low && limits === undefined) return <MeterRow name={short} percent={0} forms={[]} blank="…" />;
    if (reading === undefined) {
      return (
        <>
          <Icon path={gaugePath} />
          <Text label={short} value={limits === undefined ? waiting : dash} title={failedAt === null ? `${short}\nNo reading yet` : `${short}\nThe last try failed at ${stamp(failedAt)}`} />
        </>
      );
    }
    if (reading.applies === false) {
      return (
        <button type="button" aria-label={`${short} no limit`} className="flex min-w-0 flex-1 items-center gap-2.5 text-left" data-hover={`No ${short} limit applies now.\nThe usage check of ${stamp(reading.asOf)} gave no ${short} limit.`} onClick={() => void api.runCommand('stats.open')}>
          <Icon path={gaugePath} />
          <Text label={short} value="No limit" />
        </button>
      );
    }
    const percent = formatPercent(reading.percent);
    const labels = reading.resetsAt === null ? [short] : reading.resetsAt <= now ? [`${short} · reset ${stamp(reading.resetsAt, now)}`, short] : [`${short} · resets in ${leftOf(reading.resetsAt, now)}`, `${short} · ${leftOf(reading.resetsAt, now)}`, short];
    const title = limitTitle(reading, now);
    return (
      <button type="button" aria-label={`${short} ${percent}`} className="flex min-w-0 flex-1 items-center gap-2.5 text-left" data-hover={title} onClick={() => void api.runCommand('stats.open')}>
        <Icon path={gaugePath} />
        <span className="flex min-w-0 flex-1 flex-col">
          <Label forms={labels} />
          <MeterRow name={short} percent={reading.percent} forms={[percent]} />
        </span>
      </button>
    );
  }

  function UsageRow({ name, value, failedAt, loading, now }: { name: string; value: LimitReading | undefined; failedAt: number | null; loading: boolean; now: number }) {
    if (value === undefined || value.applies === false) {
      const hover = value === undefined ? (failedAt === null ? `${name}\nNo reading yet` : `${name}\nThe last try failed at ${stamp(failedAt)}`) : `No ${name} limit applies now.\nThe usage check of ${stamp(value.asOf)} gave no ${name} limit.`;
      return (
        <div className="flex min-w-0 items-baseline gap-2" data-hover={hover}>
          <span className="min-w-0 flex-1 truncate text-base text-text">{name}</span>
          <span className="flex-none text-sm text-muted">{value === undefined ? (loading ? waiting : 'Not known yet') : 'No limit'}</span>
        </div>
      );
    }
    const percent = formatPercent(value.percent);
    const forecast = forecastOf(value, now);
    return (
      <button type="button" aria-label={`${name} ${percent}`} className="flex min-w-0 flex-col gap-1 text-left" data-hover={limitTitle(value, now)} onClick={() => void api.runCommand('stats.open')}>
        <span className="flex min-w-0 items-baseline gap-2">
          <span className="min-w-0 flex-1 truncate text-base text-text">{name}</span>
          <span className="type-status-value flex-none">{percent}</span>
        </span>
        <span role="meter" aria-label={name} aria-valuemin={0} aria-valuemax={100} aria-valuenow={value.percent} className="meter w-full">
          <span className="meter-fill" style={{ width: `${Math.min(100, Math.max(0, value.percent))}%` }} />
        </span>
        {value.resetsAt !== null && (
          <span className="flex min-w-0 flex-wrap gap-x-2 text-sm text-muted">
            <span>{value.resetsAt <= now ? `Reset ${stamp(value.resetsAt, now)}` : `Resets ${resetTime(value.resetsAt, now)}`}</span>
            {value.resetsAt > now && <span>{`in ${leftOf(value.resetsAt, now)}`}</span>}
          </span>
        )}
        {forecast !== null && <span className={`text-sm ${value.percent >= 100 ? 'text-red' : 'text-muted'}`}>{forecast}</span>}
      </button>
    );
  }

  const lastView = 'At least one view stays on';

  function turnView(id: UsageView, on: boolean): void {
    const off = api.getSetting('usageOff') ?? [];
    const next = on ? off.filter((each) => each !== id) : [...off.filter((each) => each !== id), id];
    api.setSetting('usageOff', next);
  }

  function UsageSettings() {
    const off = api.useSetting('usageOff') ?? [];
    const last = usageViews.filter((view) => !off.includes(view.id)).length === 1;
    return (
      <api.SettingRow name="Usage views" changed={off.length > 0} onReset={() => api.setSetting('usageOff', undefined)}>
        {usageViews.map((view) => {
          const on = !off.includes(view.id);
          return (
            <api.Checkbox key={view.id} checked={on} disabled={on && last} title={on && last ? lastView : undefined} onChange={(next) => turnView(view.id, next)}>
              {view.name}
            </api.Checkbox>
          );
        })}
      </api.SettingRow>
    );
  }

  function usageMenu(): MenuEntry[] {
    const off = api.getSetting('usageOff') ?? [];
    const last = usageViews.filter((view) => !off.includes(view.id)).length === 1;
    return usageViews.map((view) => {
      const on = !off.includes(view.id);
      return { id: `view-${view.id}`, label: view.name, checked: on, ...(on && last ? { off: lastView } : {}), run: () => turnView(view.id, !on) };
    });
  }

  function UsagePart() {
    const limits = api.useData('limits');
    const failedAt = api.useData('usageRun')?.failedAt ?? null;
    const off = api.useSetting('usageOff') ?? [];
    const now = useNow(60_000);
    const shown = usageViews.filter((view) => !off.includes(view.id));
    const none = limits !== undefined && shown.every((view) => limits.every((item) => item.limit !== view.limit));
    return (
      <div className="flex min-h-full flex-col gap-3" data-testid="usage-part">
        {none && <p className="text-base text-muted">{failedAt === null ? 'No Limits yet. Claude Code gives them after you sign in.' : `No Limits yet. The last try failed at ${stamp(failedAt)}, and the Harness tries again.`}</p>}
        {!none && shown.map((view) => (
          <UsageRow key={view.id} name={view.name} value={limits?.find((item) => item.limit === view.limit)} failedAt={failedAt} loading={limits === undefined} now={now} />
        ))}
      </div>
    );
  }

  return {
    railParts: [{ id: 'usage', title: 'Usage', component: UsagePart, menu: usageMenu, height: { min: 80, max: 800 } }],
    settings: { title: 'Usage', group: 'panels', names: ['Usage views'], component: UsageSettings },
    modules: [
      { id: 'session', place: 'status-line', title: 'Session', component: sized(SessionModule) },
      { id: 'git', place: 'status-line', title: 'Git', component: sized(GitModule) },
      { id: 'memory', place: 'status-line', everywhere: true, title: 'Memory', component: sized(MemoryModule), pcs: { base: 'session', value: () => api.getSetting('memoryPcs'), useValue: () => api.useSetting('memoryPcs'), onChange: (pcs) => api.setSetting('memoryPcs', pcs) } },
      { id: 'cost', place: 'status-line', title: 'Cost', component: sized(CostModule) },
      { id: 'session-clock', place: 'status-line', title: 'Session clock', component: sized(ClockModule) },
      { id: '5-hour', place: 'status-line', everywhere: true, title: '5-hour', component: sized(() => <LimitModule limit="five_hour" short="5-hour" />) },
      { id: 'weekly', place: 'status-line', everywhere: true, title: 'Weekly', component: sized(() => <LimitModule limit="seven_day" short="Weekly" />) },
      { id: 'fable', place: 'status-line', everywhere: true, title: 'Fable', component: sized(() => <LimitModule limit="seven_day_fable" short="Fable" />) },
      { id: 'tokens', place: 'status-line', title: 'Tokens', component: sized(TokensModule) },
      { id: 'words', place: 'status-line', title: 'Words', options: [countOption], component: sized((props: ModuleProps) => <CountModule {...props} unit="words" icon={wordsPath} />) },
      { id: 'characters', place: 'status-line', title: 'Characters', options: [countOption], component: sized((props: ModuleProps) => <CountModule {...props} unit="chars" icon={charactersPath} />) },
      { id: 'model', place: 'status-line', title: 'Model', component: sized(ModelModule) },
      { id: 'context', place: 'status-line', title: 'Context', component: sized(ContextModule) },
    ],
  };
});
