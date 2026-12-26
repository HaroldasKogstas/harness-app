import { createContext, useCallback, useContext, useEffect, useLayoutEffect, useRef, useState, type ReactNode, type SetStateAction } from 'react';
import type { FormWait, GoalWait, PendingWait, PermissionWait, PlanWait, QuestionWait, WaitAnswer, WaitQuestion } from '@harness/protocol/waits';
import { keyOf } from '@harness/protocol/keys';
import { toolName } from '@harness/protocol/tools';
import { resetTime } from '@harness/protocol/usage';
import { stamp } from '@harness/protocol/when';
import { Icon } from '../icons.tsx';
import { KeyHint, useKeyPart } from '../keys.tsx';
import { InputRenderers } from './renderers.tsx';
import { Markdown } from './Markdown.tsx';
import { BusyButton, useAnswerWait, useLate, Wait } from '../Wait.tsx';
import { Checkbox, Mark, Select } from '../controls.tsx';
import { touchFirst, usePhone, useTooSoon } from '../compact/mode.ts';
import { storageOf } from '../compact/nav.ts';
import { Sheet } from '../compact/Sheet.tsx';
import { renderDraft } from '../PromptBox.tsx';
import { Stamp } from './Stamp.tsx';

export type CardHandlers = { up?(): void; down?(): void; pick?(): void; number?(n: number): boolean; no?(): void; edit?(): void; text?(text: string): void };

export type DockedNote = { key: string; text: string; action?: { label: string; run(): void } };

type HandlersRef = { current: CardHandlers | null };

const CardContext = createContext<HandlersRef>({ current: null });

const BoxContext = createContext<{ typed: string; submit(): void; focus(): void; fill(text: string): void }>({ typed: '', submit: () => {}, focus: () => {}, fill: () => {} });

const promptBox = '[role="textbox"][aria-label="Prompt"]';

const boxEmpty = (event: Event): boolean => (event.target instanceof HTMLElement ? (event.target.textContent ?? '').trim() === '' && (event.target.closest('[data-testid="prompt-box"]')?.querySelector('[data-testid="shell-label"]') ?? null) === null : true);

const inField = (event: Event): boolean => event.target instanceof HTMLElement && event.target.closest('input, select, textarea') !== null;

function useCardHandlers(handlers: CardHandlers): void {
  const ref = useContext(CardContext);
  useLayoutEffect(() => {
    ref.current = handlers;
    return () => {
      if (ref.current === handlers) ref.current = null;
    };
  });
}

function Frame({ label, title, aside, children }: { label: string; title: ReactNode; aside?: ReactNode; children: ReactNode }) {
  return (
    <section aria-label={label} className="dock-card flex flex-col gap-3 rounded-[3px] px-4 py-3.5">
      <div className="flex items-baseline gap-3">
        <h2 className="min-w-0 flex-1 text-md font-semibold text-text">{title}</h2>
        {aside}
      </div>
      {children}
    </section>
  );
}

const inView = (chip: HTMLElement | null): void => chip?.scrollIntoView?.({ block: 'nearest', inline: 'nearest' });

type Row = { label: ReactNode; detail?: ReactNode; hint: number | 'card.no'; note?: string; mark?: 'radio' | 'check'; on?: boolean; pick(): void };

function Rows({ rows, selected, onSelect, onOver, className = 'flex-none' }: { rows: Row[]; selected: number; onSelect(index: number): void; onOver?(index: number): void; className?: string }) {
  const list = useRef<HTMLDivElement>(null);
  const shown = useRef(selected);
  const tooSoon = useTooSoon();
  useLayoutEffect(() => {
    if (shown.current === selected) return;
    shown.current = selected;
    list.current?.children[selected]?.scrollIntoView?.({ block: 'nearest' });
  }, [selected]);
  const picked = rows[selected]?.on === true;
  useEffect(() => {
    const row = list.current?.children[selected];
    const card = list.current?.closest('.dock-card');
    if (!picked || row === undefined || card == null || typeof ResizeObserver === 'undefined') return;
    let seen = false;
    const sizes = new ResizeObserver(() => {
      if (seen) row.scrollIntoView({ block: 'nearest' });
      seen = true;
    });
    for (const part of [card, row, card.lastElementChild ?? card]) sizes.observe(part);
    return () => sizes.disconnect();
  }, [picked, selected]);
  return (
    <div ref={list} role="listbox" aria-label="Answers" className={`flex flex-col gap-1.5 ${className}`}>
      {rows.map((row, index) => (
        <div
          key={index}
          role="option"
          aria-selected={index === selected}
          aria-checked={row.mark === undefined ? undefined : row.on === true}
          data-on={row.on === true || undefined}
          onMouseEnter={() => onOver?.(index)}
          onMouseDown={(event) => event.preventDefault()}
          onClick={(event) => {
            if ((event.detail > 1 && row.mark !== 'check') || tooSoon()) return;
            onSelect(index);
            row.pick();
          }}
          className="answer"
        >
          {row.mark !== undefined && <Mark kind={row.mark} on={row.on === true} />}
          <span className="flex min-w-0 flex-1 flex-col gap-0.5">
            <span className="[overflow-wrap:anywhere]">
              {row.label}
              {row.note !== undefined && <span className="flair ml-2 inline-block align-middle">{row.note}</span>}
            </span>
            {row.detail}
          </span>
          <KeyHint action={typeof row.hint === 'number' ? 'card.number' : row.hint} index={typeof row.hint === 'number' ? row.hint - 1 : 0} />
        </div>
      ))}
    </div>
  );
}

const keptKey = 'harness-cards';

const kept = new Map(JSON.parse(storageOf('sessionStorage')?.getItem(keptKey) ?? '[]') as Array<[string, unknown]>);

const unkept = new Set<string>();

export function keepCards(): void {
  storageOf('sessionStorage')?.setItem(keptKey, JSON.stringify([...kept].filter(([key]) => !unkept.has(key.slice(0, key.lastIndexOf(':'))))));
}

function useKept<T>(key: string, initial: T): [T, (next: SetStateAction<T>) => void] {
  const [value, setValue] = useState<T>(() => (kept.has(key) ? (kept.get(key) as T) : initial));
  const set = (next: SetStateAction<T>): void =>
    setValue((old) => {
      const value = next instanceof Function ? next(old) : next;
      kept.set(key, value);
      return value;
    });
  return [value, set];
}

function useSelection(count: number, key: string): [number, (index: number) => void, CardHandlers] {
  const [selected, setSelected] = useKept(`${key}:selected`, 0);
  return [selected, setSelected, { up: () => setSelected((index) => Math.max(0, index - 1)), down: () => setSelected((index) => Math.min(count - 1, index + 1)) }];
}

const inputBox = 'max-h-60 overflow-y-auto rounded-[3px] bg-well px-2 py-1.5 font-mono text-sm whitespace-pre-wrap text-text [overflow-wrap:anywhere]';

function InputFields({ input }: { input: Record<string, unknown> }) {
  return (
    <dl className={`${inputBox} flex flex-col gap-1.5`}>
      {Object.entries(input).map(([key, value]) => (
        <div key={key} className="flex flex-col">
          <dt className="text-faint">{key}</dt>
          <dd>{typeof value === 'string' ? value : JSON.stringify(value, null, 2)}</dd>
        </div>
      ))}
    </dl>
  );
}

function PermissionCard({ wait, project, incognito, onAnswer }: { wait: PermissionWait; project: string; incognito: boolean; onAnswer(answer: WaitAnswer): void }) {
  const rows: Row[] = [
    { label: 'Allow once', hint: 1, pick: () => onAnswer('once') },
    { label: 'Allow for this Session', hint: 2, pick: () => onAnswer('session') },
    ...(incognito ? [] : [{ label: `Always allow in ${project}`, hint: 3 as const, pick: () => onAnswer('always') }]),
    { label: 'Deny', hint: 'card.no', pick: () => onAnswer('deny') },
  ];
  const [selected, setSelected, moves] = useSelection(rows.length, wait.id);
  const command = typeof wait.input.command === 'string' ? wait.input.command : null;
  const changes = wait.tool === 'Edit' || wait.tool === 'Write';
  useCardHandlers({
    ...moves,
    pick: () => rows[selected]?.pick(),
    number: (n) => n < rows.length && (rows[n - 1]?.pick(), true),
    no: () => onAnswer('deny'),
    text: (text) => onAnswer({ text }),
  });
  return (
    <Frame label="Permission prompt" title={command !== null ? 'Allow this command?' : changes ? 'Allow this change?' : 'Allow this tool call?'}>
      <div className="flex min-w-0 flex-none items-baseline gap-2">
        <span title={wait.tool} className="font-mono text-sm text-acc2">{toolName(wait.tool)}</span>
        {command !== null
          ? typeof wait.input.description === 'string' && <span className="min-w-0 truncate text-base text-muted">{wait.input.description}</span>
          : wait.target !== null && <code className="min-w-0 truncate rounded-[2px] bg-well px-1.5 py-0.5 font-mono text-base text-text">{wait.target}</code>}
      </div>
      {command !== null ? (
        <pre data-testid="permission-input" className={`-mt-1.5 min-h-8 ${inputBox}`}>
          {command}
        </pre>
      ) : changes ? (
        <div data-testid="permission-input" className="-mt-1.5 max-h-60 min-h-8 overflow-y-auto rounded-[3px] border border-line2 *:m-0">
          <InputRenderers id={wait.id} name={wait.tool} input={wait.input} fallback={<InputFields input={wait.input} />} />
        </div>
      ) : (
        Object.keys(wait.input).length > 0 && (
          <div data-testid="permission-input" className="-mt-1.5 flex min-h-8 flex-col">
            <InputFields input={wait.input} />
          </div>
        )
      )}
      {wait.reason !== null && <p className="-mt-1.5 flex-none text-base text-muted [overflow-wrap:anywhere]">{wait.reason}</p>}
      <Rows rows={rows} selected={selected} onSelect={setSelected} />
    </Frame>
  );
}

const recommended = / \(Recommended\)$/;

const unfenced = (preview: string): string => preview.replace(/^[ \t]*```.*\n?/gm, '').trimEnd();

function QuestionCard({ wait, onAnswer }: { wait: QuestionWait; onAnswer(answer: WaitAnswer): void }) {
  const box = useContext(BoxContext);
  const [step, setStep] = useKept(`${wait.id}:step`, 0);
  const [chosen, setChosen] = useKept<Record<string, string[]>>(`${wait.id}:chosen`, {});
  const [other, setOther] = useKept(`${wait.id}:other`, false);
  const [texts, setTexts] = useKept<Record<string, string>>(`${wait.id}:texts`, {});
  const question = wait.questions[step] as WaitQuestion;
  const last = step === wait.questions.length - 1;
  const picks = chosen[question.question] ?? [];
  const labels = question.options.map((option) => option.label);
  const custom = picks.find((pick) => !labels.includes(pick));
  const otherOn = other || custom !== undefined || box.typed !== '';
  const count = question.options.length + 1 + (question.multiSelect ? 1 : 0);
  const [selected, setSelected, moves] = useSelection(count, wait.id);
  const phone = usePhone();
  const previews = question.options.map((option) => unfenced(option.preview ?? ''));
  const beside = !phone && previews.some((preview) => preview !== '');
  const [looked, setLooked] = useState(selected);
  useEffect(() => {
    if (selected <= question.options.length) setLooked(selected);
  }, [selected, step]);
  const shown = useRef(step);
  const text = useRef<HTMLParagraphElement>(null);
  useLayoutEffect(() => {
    const card = text.current?.closest('.dock-card');
    if (card != null) card.scrollTop = 0;
  }, [step]);
  useEffect(() => {
    if (shown.current === step) return;
    shown.current = step;
    box.fill(custom ?? '');
  });

  function to(index: number): void {
    if (box.typed !== '') {
      setChosen({ ...chosen, [question.question]: question.multiSelect ? [...picks.filter((pick) => labels.includes(pick)), box.typed] : [box.typed] });
      setTexts({ ...texts, [question.question]: box.typed });
    }
    setStep(index);
    setSelected(0);
    setOther(false);
  }

  function go(next: Record<string, string[]>): void {
    if (last) onAnswer({ answers: Object.fromEntries(Object.entries(next).map(([key, value]) => [key, value.join(', ')])) });
    else {
      setStep(step + 1);
      setSelected(0);
      setOther(false);
    }
  }

  function choose(label: string): void {
    if (question.multiSelect) setChosen({ ...chosen, [question.question]: picks.includes(label) ? picks.filter((item) => item !== label) : [...picks, label] });
    else {
      if (box.typed !== '') setTexts({ ...texts, [question.question]: box.typed });
      const next = { ...chosen, [question.question]: [label] };
      setChosen(next);
      go(next);
    }
  }

  function pickOther(): void {
    if (question.multiSelect && otherOn) {
      const text = box.typed !== '' ? box.typed : custom;
      if (text !== undefined) setTexts({ ...texts, [question.question]: text });
      setOther(false);
      setChosen({ ...chosen, [question.question]: picks.filter((pick) => labels.includes(pick)) });
      if (box.typed !== '') box.fill('');
      return;
    }
    setOther(true);
    const text = custom ?? texts[question.question];
    if (box.typed === '' && text !== undefined) box.fill(text);
    box.focus();
  }

  const focusAfter = (index: number): void => {
    setLooked(index);
    setSelected(question.multiSelect && index < labels.length ? rows.length : index);
  };
  const mark: Row['mark'] = question.multiSelect ? 'check' : 'radio';
  const rows: Row[] = [
    ...question.options.map((option, index) => ({
      hint: index + 1,
      mark,
      on: picks.includes(option.label) && (question.multiSelect || !otherOn),
      note: recommended.test(option.label) ? 'Recommended' : undefined,
      label: option.label.replace(recommended, ''),
      detail: (
        <>
          {option.description !== '' && <span className="text-base text-muted">{option.description}</span>}
          {!beside && previews[index] !== '' && <pre data-testid="option-preview" className="mt-1 overflow-x-auto rounded-[2px] bg-well px-2 py-1.5 font-mono text-sm text-text">{previews[index]}</pre>}
        </>
      ),
      pick: () => choose(option.label),
    })),
    {
      hint: question.options.length + 1,
      mark,
      on: otherOn,
      label: 'Other',
      detail: !otherOn ? undefined : box.typed !== '' || custom !== undefined ? (
        <span data-testid="other-text" className="line-clamp-3 text-base whitespace-pre-wrap text-text [overflow-wrap:anywhere]">
          {box.typed !== '' ? box.typed : custom}
        </span>
      ) : (
        <span className="text-base text-faint">Type your answer in the Prompt box</span>
      ),
      pick: pickOther,
    },
  ];
  const forward = (): void => (box.typed !== '' ? box.submit() : go(chosen));
  const ready = question.multiSelect || box.typed !== '' || (other ? custom !== undefined : picks.length > 0);
  useCardHandlers({
    ...moves,
    pick: () => (selected === rows.length ? forward() : rows[selected]?.pick()),
    number: (n) => n <= rows.length && (focusAfter(n - 1), rows[n - 1]?.pick(), true),
    no: () => onAnswer('deny'),
    text: (text) => {
      const next = { ...chosen, [question.question]: question.multiSelect ? [...picks.filter((pick) => labels.includes(pick)), text] : [text] };
      setTexts({ ...texts, [question.question]: text });
      setChosen(next);
      go(next);
    },
  });
  const total = wait.questions.length;
  return (
    <Frame
      label="Question"
      title={
        <>
          {total === 1 ? 'Claude asks a question' : `Claude asks ${total} questions`}
          {wait.at !== undefined && (
            <span className="ml-2.5 font-mono text-xs font-normal text-faint">
              <Stamp iso={wait.at} testId="ask-time" />
            </span>
          )}
        </>
      }
      aside={
        total > 1 && (
          <span data-testid="step-count" className="flex-none font-mono text-xs text-faint">
            {step + 1} of {total}
          </span>
        )
      }
    >
      {total > 1 && (
        <div data-testid="step-bar" className="-mt-1 flex flex-wrap items-center gap-1.5">
          {wait.questions.map((item, index) => {
            const done = (chosen[item.question]?.length ?? 0) > 0;
            const open = wait.questions.findIndex((each) => (chosen[each.question]?.length ?? 0) === 0);
            return (
              <button
                key={index}
                type="button"
                ref={index === step ? inView : undefined}
                aria-current={index === step ? 'step' : undefined}
                data-done={done || undefined}
                disabled={!done && open !== -1 && index > open}
                onMouseDown={(event) => event.preventDefault()}
                onClick={() => index !== step && to(index)}
                className="step-chip reach"
              >
                {done && <Icon name="check" className="size-3 [stroke-width:2.5]" />}
                {item.header}
              </button>
            );
          })}
        </div>
      )}
      <p ref={text} className="text-md leading-normal font-medium text-text [overflow-wrap:anywhere]">{question.question}</p>
      {beside ? (
        <div className="flex min-h-20 gap-3">
          <Rows key={step} rows={rows} selected={selected} onSelect={focusAfter} onOver={setLooked} className="min-w-0 flex-[2] overflow-y-auto" />
          <div className="grid min-w-0 flex-[3] content-start overflow-auto rounded-[3px] bg-well px-2.5 py-2">
            {previews.map((preview, index) => (
              <pre key={index} data-testid="option-preview" aria-hidden={index !== looked} className={`font-mono text-sm text-text [grid-area:1/1] ${index === looked ? '' : 'invisible'}`}>
                {preview}
              </pre>
            ))}
          </div>
        </div>
      ) : (
        <Rows key={step} rows={rows} selected={selected} onSelect={focusAfter} className="min-h-20 overflow-y-auto" />
      )}
      <div className="flex flex-none items-center justify-end gap-2">
        {step > 0 && (
          <button
            type="button"
            onMouseDown={(event) => event.preventDefault()}
            onClick={() => to(step - 1)}
            className="btn btn-secondary"
          >
            Back
          </button>
        )}
        <button type="button" disabled={!ready} data-focus={selected === rows.length || undefined} onMouseDown={(event) => event.preventDefault()} onClick={forward} className="btn btn-primary">
          {last ? 'Send answers' : 'Next'}
          {question.multiSelect && (
            <span className={selected === rows.length ? 'contents' : 'inline-flex opacity-40'}>
              <KeyHint action="card.pick" />
            </span>
          )}
        </button>
      </div>
    </Frame>
  );
}

type FormValue = string | number | boolean;

function FormCard({ wait, onAnswer }: { wait: FormWait; onAnswer(answer: WaitAnswer): void }) {
  const [values, setValues] = useKept<Record<string, FormValue>>(`${wait.id}:values`, {});
  const missing = wait.fields.some((field) => field.required && (values[field.name] === undefined || values[field.name] === ''));
  const open = (): void => {
    if (wait.url !== null) window.open(wait.url, '_blank');
    onAnswer({ content: {} });
  };
  const send = (): void => {
    if (!missing) onAnswer({ content: values });
  };
  const rows: Row[] = [
    { label: 'Open in the browser', hint: 1, pick: open },
    { label: 'Decline', hint: 'card.no', pick: () => onAnswer('deny') },
  ];
  const [selected, setSelected, moves] = useSelection(rows.length, wait.id);
  useCardHandlers(wait.url !== null ? { ...moves, pick: () => rows[selected]?.pick(), number: (n) => n === 1 && (open(), true), no: () => onAnswer('deny') } : { pick: send, no: () => onAnswer('deny') });
  const set = (name: string, value: FormValue | undefined): void => setValues((current) => (value === undefined ? Object.fromEntries(Object.entries(current).filter(([key]) => key !== name)) : { ...current, [name]: value }));
  return (
    <Frame label="MCP form" title={`The MCP server ${wait.server} asks`}>
      <p className="text-base text-text">{wait.message}</p>
      {wait.url !== null ? (
        <Rows rows={rows} selected={selected} onSelect={setSelected} />
      ) : (
        <form
          className="flex flex-col gap-3"
          onSubmit={(event) => {
            event.preventDefault();
            send();
          }}
        >
          {wait.fields.map((field) => field.type === 'boolean' ? (
            <label key={field.name} className="grid grid-cols-[auto_minmax(0,1fr)] items-center gap-x-2 gap-y-1 text-base text-text">
              <Checkbox checked={values[field.name] === true} onChange={(checked) => set(field.name, checked)} />
              <span>
                {field.title}
                {field.required ? ' *' : ''}
              </span>
              {field.description !== null && <span className="col-start-2 text-sm text-faint">{field.description}</span>}
            </label>
          ) : (
            <label key={field.name} className="flex flex-col gap-1 text-base text-muted">
              <span>
                {field.title}
                {field.required ? ' *' : ''}
              </span>
              {field.type === 'choice' ? (
                <Select label={field.title} value={String(values[field.name] ?? '')} options={[{ value: '', label: 'Pick one' }, ...field.choices.map((choice) => ({ value: choice, label: choice }))]} onChange={(value) => set(field.name, value === '' ? undefined : value)} className="h-8 text-base" />
              ) : (
                <input
                  type={field.type === 'number' ? 'number' : 'text'}
                  value={String(values[field.name] ?? '')}
                  onChange={(event) => set(field.name, event.target.value === '' ? undefined : field.type === 'number' ? Number(event.target.value) : event.target.value)}
                  className="field h-8"
                />
              )}
              {field.description !== null && <span className="text-sm text-faint">{field.description}</span>}
            </label>
          ))}
          <div className="flex justify-end gap-2">
            <button type="button" onClick={() => onAnswer('deny')} className="btn btn-secondary">
              Decline
            </button>
            <button type="submit" disabled={missing} className="btn btn-primary">
              Send
            </button>
          </div>
        </form>
      )}
    </Frame>
  );
}

function PlanCard({ wait, incognito, onAnswer }: { wait: PlanWait; incognito: boolean; onAnswer(answer: WaitAnswer): void }) {
  const [editing, setEditing] = useKept(`${wait.id}:editing`, false);
  const [plan, setPlan] = useKept(`${wait.id}:plan`, wait.plan);
  const inSheet = usePhone();
  const approve = (mode: 'auto' | 'ask' | 'clear'): void => onAnswer(plan === wait.plan ? { approve: mode } : { approve: mode, plan });
  const rows: Row[] = [
    { label: 'Approve, auto edits', hint: 1, pick: () => approve('auto') },
    { label: 'Approve, ask before edits', hint: 2, pick: () => approve('ask') },
    ...(incognito ? [] : [{ label: 'Approve, clear context', hint: 3 as const, pick: () => approve('clear') }]),
    { label: 'Keep planning', hint: 'card.no', pick: () => onAnswer('deny') },
  ];
  const [selected, setSelected, moves] = useSelection(rows.length, wait.id);
  useCardHandlers({
    ...moves,
    pick: () => rows[selected]?.pick(),
    number: (n) => n < rows.length && (rows[n - 1]?.pick(), true),
    no: () => onAnswer('deny'),
    edit: () => setEditing(true),
    text: (text) => onAnswer({ text }),
  });
  return (
    <Frame
      label="Plan"
      title="Plan ready"
      aside={
        !editing && (
          <button type="button" onMouseDown={(event) => event.preventDefault()} onClick={() => setEditing(true)} className="plan-edit flex flex-none items-center gap-1.5 self-center text-sm text-muted hover:text-text">
            <Icon name="edit" className="size-3.5" />
            Edit the plan
            <KeyHint action="card.edit" />
          </button>
        )
      }
    >
      {editing && inSheet && (
        <Sheet label="Edit the plan" full onClose={() => setEditing(false)}>
          <textarea aria-label="Plan text" autoFocus value={plan} onChange={(event) => setPlan(event.target.value)} className="plan-field" />
        </Sheet>
      )}
      {editing && !inSheet ? (
        <textarea aria-label="Plan text" autoFocus value={plan} onChange={(event) => setPlan(event.target.value)} className="type-prose h-[50vh] min-h-11 resize-none rounded-[3px] border border-acc-line bg-well p-2.5 text-text outline-none" />
      ) : (
        <div data-testid="plan-text" className="max-h-[50vh] min-h-11 overflow-y-auto rounded-[3px] border border-line2 bg-well p-2.5">
          <Markdown text={plan} className="type-prose leading-[1.62] text-text" />
        </div>
      )}
      {(editing || plan !== wait.plan) && <p className="flex-none text-sm text-faint">The answer sends the edited plan</p>}
      <Rows rows={rows} selected={selected} onSelect={setSelected} />
    </Frame>
  );
}

function GoalCard({ wait, onAnswer }: { wait: GoalWait; onAnswer(answer: WaitAnswer): void }) {
  const rows: Row[] = [
    { label: 'Approve the goal', hint: 1, pick: () => onAnswer('approve') },
    { label: 'Decline', hint: 'card.no', pick: () => onAnswer('deny') },
  ];
  const [selected, setSelected, moves] = useSelection(rows.length, wait.id);
  useCardHandlers({ ...moves, pick: () => rows[selected]?.pick(), number: (n) => n === 1 && (onAnswer('approve'), true), no: () => onAnswer('deny') });
  return (
    <Frame label="Goal proposal" title="Claude proposes a goal">
      <div className="type-prose min-h-11 overflow-y-auto rounded-[3px] border border-line2 bg-well p-2.5 whitespace-pre-wrap text-text">{wait.goal}</div>
      <Rows rows={rows} selected={selected} onSelect={setSelected} />
    </Frame>
  );
}

export const continueLimitMs = 30_000;

export function ContinueBanner({ cutAt, answer, onContinue }: { cutAt: number; answer?: unknown; onContinue(): void }) {
  const time = stamp(cutAt);
  const wait = useAnswerWait(`${cutAt}|${String(answer)}`, continueLimitMs);
  return (
    <Frame label="Continue banner" title="The Turn stopped before its end">
      <p className="text-base text-muted">Claude Code stopped at {time}, while it worked. Continue the Turn, or send a new Prompt.</p>
      {wait.late && (
        <p role="alert" className="text-base text-red">
          The Turn did not continue. Try again, or send a new Prompt.
        </p>
      )}
      <div className="flex justify-end">
        <BusyButton
          busy={wait.busy}
          busyText="Continuing…"
          onClick={() => {
            wait.start();
            onContinue();
          }}
          className="btn btn-primary"
        >
          Continue
        </BusyButton>
      </div>
    </Frame>
  );
}

export const usagePage = 'https://claude.ai/settings/usage';

export function LimitNotice({ name, resetsAt, onWait }: { name: string | null; resetsAt: number | null; onWait(): void }) {
  return (
    <Frame
      label="Limit notice"
      title={resetsAt === null ? 'No Limit stops this Session' : `${name ?? 'A Limit'} reached · resets ${resetTime(resetsAt, Date.now())}`}
      aside={
        <button type="button" aria-label="Close" title="Close" onClick={onWait} className="flex size-[26px] flex-none items-center justify-center self-start rounded-[3px] text-muted hover:bg-hover hover:text-text">
          <Icon name="x" className="size-3.5" />
        </button>
      }
    >
      <p className="text-base text-muted">
        {resetsAt === null ? 'The usage page of claude.ai shows your Limits.' : `At the reset, the Session goes on by itself, and its Queue goes out.${name?.startsWith('Weekly limit, ') === true ? ' Pick another model to go on now.' : ''}`}
      </p>
      <div className="flex items-center justify-end gap-2">
        <a href={usagePage} target="_blank" rel="noreferrer" className="btn btn-secondary">
          Usage page
        </a>
        {resetsAt !== null && (
          <button type="button" onClick={onWait} className="btn btn-primary">
            Wait
          </button>
        )}
      </div>
    </Frame>
  );
}

export function WaitCard({ wait, project, incognito = false, onAnswer: answer }: { wait: PendingWait; project: string; incognito?: boolean; onAnswer(answer: WaitAnswer): void }) {
  useLayoutEffect(() => {
    if (incognito) unkept.add(wait.id);
  }, [incognito, wait.id]);
  const onAnswer = (given: WaitAnswer): void => {
    for (const key of kept.keys()) if (key.startsWith(`${wait.id}:`)) kept.delete(key);
    answer(given);
  };
  if (wait.kind === 'permission') return <PermissionCard key={wait.id} wait={wait} project={project} incognito={incognito} onAnswer={onAnswer} />;
  if (wait.kind === 'question') return wait.questions.length === 0 ? null : <QuestionCard key={wait.id} wait={wait} onAnswer={onAnswer} />;
  if (wait.kind === 'plan') return <PlanCard key={wait.id} wait={wait} incognito={incognito} onAnswer={onAnswer} />;
  if (wait.kind === 'goal') return <GoalCard key={wait.id} wait={wait} onAnswer={onAnswer} />;
  return <FormCard key={wait.id} wait={wait} onAnswer={onAnswer} />;
}

const noneSent: ReadonlySet<string> = new Set();

export function WaitCards({ waits, sent = noneSent, project, incognito = false, onAnswer }: { waits: readonly PendingWait[]; sent?: ReadonlySet<string>; project: string; incognito?: boolean; onAnswer(id: string, answer: WaitAnswer): void }) {
  const [picked, setPicked] = useState<string | null>(null);
  const at = waits.findIndex((wait) => wait.id === picked);
  const index = at >= 0 ? at : Math.max(0, waits.findIndex((wait) => !sent.has(wait.id)));
  const wait = waits[index];
  const going = wait !== undefined && sent.has(wait.id);
  const late = useLate(going ? wait.id : null);
  if (wait === undefined) return null;
  const card = <WaitCard wait={wait} project={project} incognito={incognito} onAnswer={(answer) => !going && onAnswer(wait.id, answer)} />;
  const frame = { inert: waits.every((item) => sent.has(item.id)), 'data-going': late || undefined };
  const words = late && <Wait delay={0} text="Sending your answer…" className="absolute top-1/2 left-1/2 -translate-1/2 rounded-[3px] border border-line2 bg-raised px-3.5 py-1.5" />;
  if (waits.length < 2)
    return (
      <div {...frame} className="relative flex min-h-0 flex-col">
        {card}
        {words}
      </div>
    );
  const go = (by: number): void => setPicked(waits[(index + by + waits.length) % waits.length]?.id ?? null);
  const step = 'rounded-[2px] px-1.5 hover:bg-hover hover:text-text';
  return (
    <div {...frame} className="relative flex min-h-0 flex-col gap-1">
      <div data-testid="card-steps" className="flex flex-none items-center justify-end gap-1.5 font-mono text-xs text-faint">
        <button type="button" aria-label="Previous card" onMouseDown={(event) => event.preventDefault()} onClick={() => go(-1)} className={step}>
          ‹
        </button>
        <span>
          Card {index + 1} of {waits.length}
        </span>
        <button type="button" aria-label="Next card" onMouseDown={(event) => event.preventDefault()} onClick={() => go(1)} className={step}>
          ›
        </button>
      </div>
      {card}
      {words}
    </div>
  );
}

const promptKey = (wait: string): string => `${wait}:prompt`;

export const holdsPrompt = (wait: string): boolean => kept.get(promptKey(wait)) === true;

export function DockedArea({ card, wait = null, items = [], notes = [], handlers, children }: { card: ReactNode; wait?: string | null; items?: ReactNode[]; notes?: DockedNote[]; handlers?: HandlersRef; children: ReactNode }) {
  const own = useRef<CardHandlers | null>(null);
  const ref = handlers ?? own;
  const run = (event: Event, action: (current: CardHandlers) => boolean | void): boolean | void => {
    const current = ref.current;
    if (current === null || !boxEmpty(event)) return false;
    return action(current);
  };
  const once = (event: Event, action: (current: CardHandlers) => boolean | void): boolean | void => run(event, (current) => ((event as KeyboardEvent).repeat ? undefined : action(current)));
  const keys = useKeyPart('Card', {
    'card.up': (event) => run(event, (current) => (inField(event) || current.up === undefined ? false : current.up())),
    'card.down': (event) => run(event, (current) => (inField(event) || current.down === undefined ? false : current.down())),
    'card.pick': (event) => once(event, (current) => (inField(event) || event.target instanceof HTMLButtonElement || current.pick === undefined ? false : current.pick())),
    'card.number': (event) => once(event, (current) => !inField(event) && (event as KeyboardEvent).key === keyOf(event as KeyboardEvent) && current.number?.(Number((event as KeyboardEvent).key)) === true),
    'card.no': (event) => once(event, (current) => (current.no === undefined ? false : current.no())),
    'card.edit': () => {
      const edit = ref.current?.edit;
      if (edit === undefined) return false;
      edit();
    },
  });
  const area = useRef<HTMLDivElement | null>(null);
  const [typed, setTyped] = useState('');
  const [isPrompt, setPrompt] = useState(false);
  const setArea = useCallback(
    (element: HTMLDivElement | null) => {
      area.current = element;
      return keys(element);
    },
    [keys],
  );
  useLayoutEffect(() => {
    const root = area.current;
    if (root === null) return;
    const read = (): void => {
      const field = root.querySelector<HTMLElement>(promptBox);
      const text = (field?.textContent ?? '').trim();
      if (wait !== null && (text === '' ? field?.dataset.hint !== undefined : !kept.has(promptKey(wait)))) kept.set(promptKey(wait), text !== '');
      setTyped(text);
      setPrompt(wait !== null && holdsPrompt(wait));
    };
    read();
    const observer = new MutationObserver(read);
    observer.observe(root, { subtree: true, childList: true, characterData: true, attributeFilter: ['data-hint'] });
    return () => observer.disconnect();
  }, [wait]);
  const box = {
    typed: isPrompt ? '' : typed,
    focus: () => {
      if (wait !== null) kept.set(promptKey(wait), false);
      setPrompt(false);
      area.current?.querySelector<HTMLElement>(promptBox)?.focus();
    },
    submit: () => {
      const send = area.current?.querySelector<HTMLElement>('[data-send]');
      if (touchFirst()) send?.focus();
      send?.click();
    },
    fill: (text: string) => {
      const root = area.current?.querySelector<HTMLElement>(promptBox);
      if (root === null || root === undefined || isPrompt) return;
      if (!touchFirst()) root.focus();
      renderDraft(root, { parts: text === '' ? [] : [{ kind: 'text', text }], cursor: text.length });
      root.dispatchEvent(new Event('input', { bubbles: true }));
      setTyped(text.trim());
    },
  };
  return (
    <CardContext value={ref}>
      <BoxContext value={box}>
        <div ref={setArea} data-testid="docked-area" className="flex min-h-0 flex-col gap-2">
          {card}
          {isPrompt && (
            <p data-testid="prompt-first" className="font-mono text-xs text-faint">
              You began this text before Claude asked. It goes to the Queue, not to the card.
            </p>
          )}
          {items}
          {notes.map((note) => (
            <p key={note.key} role="alert" className="flex items-center gap-3 rounded-[3px] border border-red px-3 py-2 text-red">
              <span className="min-w-0 flex-1">{note.text}</span>
              {note.action !== undefined && (
                <button type="button" onClick={note.action.run} className="btn btn-secondary h-7">
                  {note.action.label}
                </button>
              )}
            </p>
          ))}
          {children}
        </div>
      </BoxContext>
    </CardContext>
  );
}
