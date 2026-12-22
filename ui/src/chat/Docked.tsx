import { createContext, useCallback, useContext, useEffect, useLayoutEffect, useRef, useState, type ReactNode, type SetStateAction } from 'react';
import type { FormWait, GoalWait, PendingWait, PermissionWait, PlanWait, QuestionWait, WaitAnswer, WaitQuestion } from '@harness/protocol/waits';
import { keyOf } from '@harness/protocol/keys';
import { resetTime } from '@harness/protocol/usage';
import { stamp } from '@harness/protocol/when';
import { Icon } from '../icons.tsx';
import { KeyHint, useKeyPart } from '../keys.tsx';
import { InputRenderers } from './renderers.tsx';
import { Markdown } from './Markdown.tsx';
import { BusyButton, useAnswerWait } from '../Wait.tsx';
import { Checkbox, Mark, Select } from '../controls.tsx';
import { renderDraft } from '../PromptBox.tsx';
import { Stamp } from './Stamp.tsx';

export type CardHandlers = { up?(): void; down?(): void; pick?(): void; number?(n: number): boolean; no?(): void; edit?(): void; text?(text: string): void };

export type DockedNote = { key: string; text: string; action?: { label: string; run(): void } };

type HandlersRef = { current: CardHandlers | null };

const CardContext = createContext<HandlersRef>({ current: null });

const BoxContext = createContext<{ typed: string; submit(): void; fill(text: string): void }>({ typed: '', submit: () => {}, fill: () => {} });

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
        <h2 className="min-w-0 flex-1 text-[14px] font-semibold text-text">{title}</h2>
        {aside}
      </div>
      {children}
    </section>
  );
}

type Row = { label: ReactNode; detail?: ReactNode; hint: number | 'card.no'; note?: string; mark?: 'radio' | 'check'; on?: boolean; pick(): void };

function Rows({ rows, selected, onSelect }: { rows: Row[]; selected: number; onSelect(index: number): void }) {
  return (
    <div role="listbox" aria-label="Answers" className="flex flex-col gap-1.5">
      {rows.map((row, index) => (
        <div
          key={index}
          role="option"
          aria-selected={index === selected}
          aria-checked={row.mark === undefined ? undefined : row.on === true}
          data-on={row.on === true || undefined}
          onMouseDown={(event) => event.preventDefault()}
          onClick={() => {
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

const kept = new Map<string, unknown>();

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

const inputBox = 'max-h-60 overflow-y-auto rounded-[3px] bg-well px-2 py-1.5 font-mono text-[12px] whitespace-pre-wrap text-text [overflow-wrap:anywhere]';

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

function PermissionCard({ wait, project, onAnswer }: { wait: PermissionWait; project: string; onAnswer(answer: WaitAnswer): void }) {
  const rows: Row[] = [
    { label: 'Allow once', hint: 1, pick: () => onAnswer('once') },
    { label: 'Allow for this Session', hint: 2, pick: () => onAnswer('session') },
    { label: `Always allow in ${project}`, hint: 3, pick: () => onAnswer('always') },
    { label: 'Deny', hint: 'card.no', pick: () => onAnswer('deny') },
  ];
  const [selected, setSelected, moves] = useSelection(rows.length, wait.id);
  const command = typeof wait.input.command === 'string' ? wait.input.command : null;
  const changes = wait.tool === 'Edit' || wait.tool === 'Write';
  useCardHandlers({
    ...moves,
    pick: () => rows[selected]?.pick(),
    number: (n) => n <= 3 && (rows[n - 1]?.pick(), true),
    no: () => onAnswer('deny'),
    text: (text) => onAnswer({ text }),
  });
  return (
    <Frame label="Permission prompt" title={command !== null ? 'Allow this command?' : changes ? 'Allow this change?' : 'Allow this tool call?'}>
      <div className="flex flex-col gap-1.5">
        <div className="flex min-w-0 items-baseline gap-2">
          <span className="font-mono text-[11.5px] text-acc2">{wait.tool}</span>
          {command !== null
            ? typeof wait.input.description === 'string' && <span className="min-w-0 truncate text-[12.5px] text-muted">{wait.input.description}</span>
            : wait.target !== null && <code className="min-w-0 truncate rounded-[2px] bg-well px-1.5 py-0.5 font-mono text-[12.5px] text-text">{wait.target}</code>}
        </div>
        {command !== null ? (
          <pre data-testid="permission-input" className={inputBox}>
            {command}
          </pre>
        ) : changes ? (
          <div data-testid="permission-input" className="max-h-60 overflow-y-auto rounded-[3px] border border-line2">
            <InputRenderers id={wait.id} name={wait.tool} input={wait.input} fallback={<InputFields input={wait.input} />} />
          </div>
        ) : (
          Object.keys(wait.input).length > 0 && (
            <div data-testid="permission-input">
              <InputFields input={wait.input} />
            </div>
          )
        )}
        {wait.reason !== null && <p className="text-[12.5px] text-muted [overflow-wrap:anywhere]">{wait.reason}</p>}
      </div>
      <Rows rows={rows} selected={selected} onSelect={setSelected} />
    </Frame>
  );
}

const recommended = / \(Recommended\)$/;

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
  const shown = useRef(step);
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
  }

  const mark: Row['mark'] = question.multiSelect ? 'check' : 'radio';
  const rows: Row[] = [
    ...question.options.map((option, index) => ({
      hint: index + 1,
      mark,
      on: picks.includes(option.label) && (question.multiSelect || !otherOn),
      note: recommended.test(option.label) ? 'Recommended' : undefined,
      label: option.label.replace(recommended, ''),
      detail: option.description === '' ? undefined : <span className="text-[12.5px] text-muted">{option.description}</span>,
      pick: () => choose(option.label),
    })),
    {
      hint: question.options.length + 1,
      mark,
      on: otherOn,
      label: 'Other',
      detail: !otherOn ? undefined : box.typed !== '' || custom !== undefined ? (
        <span data-testid="other-text" className="line-clamp-3 text-[12.5px] whitespace-pre-wrap text-text [overflow-wrap:anywhere]">
          {box.typed !== '' ? box.typed : custom}
        </span>
      ) : (
        <span className="text-[12.5px] text-faint">Type your answer in the Prompt box</span>
      ),
      pick: pickOther,
    },
  ];
  const forward = (): void => (box.typed !== '' ? box.submit() : go(chosen));
  const ready = question.multiSelect || box.typed !== '' || (other ? custom !== undefined : picks.length > 0);
  useCardHandlers({
    ...moves,
    pick: () => (selected === rows.length ? forward() : rows[selected]?.pick()),
    number: (n) => n <= rows.length && (setSelected(n - 1), rows[n - 1]?.pick(), true),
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
          {`Claude asks ${total} question${total === 1 ? '' : 's'}`}
          {wait.at !== undefined && (
            <span className="ml-2.5 font-mono text-[11px] font-normal text-faint">
              <Stamp iso={wait.at} testId="ask-time" />
            </span>
          )}
        </>
      }
      aside={
        total > 1 && (
          <span data-testid="step-count" className="flex-none font-mono text-[11px] text-faint">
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
                aria-current={index === step ? 'step' : undefined}
                data-done={done || undefined}
                disabled={!done && open !== -1 && index > open}
                onMouseDown={(event) => event.preventDefault()}
                onClick={() => index !== step && to(index)}
                className="step-chip"
              >
                {done && <Icon name="check" className="size-3 [stroke-width:2.5]" />}
                {item.header}
              </button>
            );
          })}
        </div>
      )}
      <p className="text-[13.5px] leading-normal font-medium text-text [overflow-wrap:anywhere]">{question.question}</p>
      <Rows rows={rows} selected={selected} onSelect={setSelected} />
      <div className="flex items-center justify-end gap-2">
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
          {question.multiSelect && <KeyHint action="card.pick" />}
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
    <Frame label="MCP form" title={wait.server}>
      <p className="text-[13px] text-text">{wait.message}</p>
      {wait.url !== null ? (
        <Rows rows={rows} selected={selected} onSelect={setSelected} />
      ) : (
        <form
          className="flex flex-col gap-2"
          onSubmit={(event) => {
            event.preventDefault();
            send();
          }}
        >
          {wait.fields.map((field) => (
            <label key={field.name} className="flex flex-col gap-1 text-[12.5px] text-muted">
              <span>
                {field.title}
                {field.required ? ' *' : ''}
              </span>
              {field.type === 'boolean' ? (
                <span className="flex">
                  <Checkbox checked={values[field.name] === true} onChange={(checked) => set(field.name, checked)} />
                </span>
              ) : field.type === 'choice' ? (
                <Select label={field.title} value={String(values[field.name] ?? '')} options={[{ value: '', label: 'Pick one' }, ...field.choices.map((choice) => ({ value: choice, label: choice }))]} onChange={(value) => set(field.name, value === '' ? undefined : value)} className="h-8 text-[13px]" />
              ) : (
                <input
                  type={field.type === 'number' ? 'number' : 'text'}
                  value={String(values[field.name] ?? '')}
                  onChange={(event) => set(field.name, event.target.value === '' ? undefined : field.type === 'number' ? Number(event.target.value) : event.target.value)}
                  className="field h-8"
                />
              )}
              {field.description !== null && <span className="text-[11.5px] text-faint">{field.description}</span>}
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

function PlanCard({ wait, onAnswer }: { wait: PlanWait; onAnswer(answer: WaitAnswer): void }) {
  const [editing, setEditing] = useKept(`${wait.id}:editing`, false);
  const [plan, setPlan] = useKept(`${wait.id}:plan`, wait.plan);
  const approve = (mode: 'auto' | 'ask' | 'clear'): void => onAnswer(plan === wait.plan ? { approve: mode } : { approve: mode, plan });
  const rows: Row[] = [
    { label: 'Approve, auto edits', hint: 1, pick: () => approve('auto') },
    { label: 'Approve, ask before edits', hint: 2, pick: () => approve('ask') },
    { label: 'Approve, clear context', hint: 3, pick: () => approve('clear') },
    { label: 'Keep planning', hint: 'card.no', pick: () => onAnswer('deny') },
  ];
  const [selected, setSelected, moves] = useSelection(rows.length, wait.id);
  useCardHandlers({
    ...moves,
    pick: () => rows[selected]?.pick(),
    number: (n) => n <= 3 && (rows[n - 1]?.pick(), true),
    no: () => onAnswer('deny'),
    edit: () => setEditing(true),
    text: (text) => onAnswer({ text }),
  });
  return (
    <Frame label="Plan" title="Plan ready">
      {editing ? (
        <textarea aria-label="Plan text" autoFocus value={plan} onChange={(event) => setPlan(event.target.value)} className="type-prose h-[50vh] resize-none rounded-[3px] border border-acc-line bg-well p-2.5 text-text outline-none" />
      ) : (
        <div data-testid="plan-text" className="max-h-[50vh] overflow-y-auto rounded-[3px] border border-line2 bg-well p-2.5">
          <Markdown text={plan} className="type-prose leading-[1.62] text-text" />
        </div>
      )}
      <span className="font-mono text-[11px] text-faint">{editing ? 'The answer sends the edited plan' : <><KeyHint action="card.edit" /> edits it</>}</span>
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
      <div className="type-prose rounded-[3px] border border-line2 bg-well p-2.5 whitespace-pre-wrap text-text">{wait.goal}</div>
      <Rows rows={rows} selected={selected} onSelect={setSelected} />
    </Frame>
  );
}

export const continueLimitMs = 30_000;

export function ContinueBanner({ cutAt, answer, onContinue }: { cutAt: number; answer?: unknown; onContinue(): void }) {
  const time = stamp(cutAt);
  const wait = useAnswerWait(`${cutAt}|${String(answer)}`, continueLimitMs);
  return (
    <Frame label="Continue banner" title="The turn stopped before its end">
      <p className="text-[12.5px] text-muted">The Engine ended at {time} while Claude worked. Continue resumes the turn, or send a new Prompt.</p>
      {wait.late && (
        <p role="alert" className="text-[12.5px] text-red">
          The turn did not continue. Try again, or send a new Prompt.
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
      <p className="text-[12.5px] text-muted">
        {resetsAt === null ? 'The usage page of claude.ai shows your Limits.' : `The Session waits until the reset, ${resetTime(resetsAt, Date.now())}. Then it continues, and its Queue goes out.${name?.startsWith('Weekly limit, ') === true ? ' When you change to another model, the wait ends, and the Queue goes out with that model.' : ''}`}
      </p>
      <div className="flex items-center justify-end gap-2">
        <a href={usagePage} target="_blank" rel="noreferrer" className="btn btn-secondary">
          Usage page
        </a>
        <button type="button" onClick={onWait} className="btn btn-primary">
          Wait
        </button>
      </div>
    </Frame>
  );
}

export function WaitCard({ wait, project, onAnswer: answer }: { wait: PendingWait; project: string; onAnswer(answer: WaitAnswer): void }) {
  const onAnswer = (given: WaitAnswer): void => {
    for (const key of kept.keys()) if (key.startsWith(`${wait.id}:`)) kept.delete(key);
    answer(given);
  };
  if (wait.kind === 'permission') return <PermissionCard key={wait.id} wait={wait} project={project} onAnswer={onAnswer} />;
  if (wait.kind === 'question') return wait.questions.length === 0 ? null : <QuestionCard key={wait.id} wait={wait} onAnswer={onAnswer} />;
  if (wait.kind === 'plan') return <PlanCard key={wait.id} wait={wait} onAnswer={onAnswer} />;
  if (wait.kind === 'goal') return <GoalCard key={wait.id} wait={wait} onAnswer={onAnswer} />;
  return <FormCard key={wait.id} wait={wait} onAnswer={onAnswer} />;
}

export function WaitCards({ waits, project, onAnswer }: { waits: readonly PendingWait[]; project: string; onAnswer(id: string, answer: WaitAnswer): void }) {
  const [picked, setPicked] = useState<string | null>(null);
  const index = Math.max(0, waits.findIndex((wait) => wait.id === picked));
  const wait = waits[index];
  if (wait === undefined) return null;
  const card = <WaitCard wait={wait} project={project} onAnswer={(answer) => onAnswer(wait.id, answer)} />;
  if (waits.length < 2) return card;
  const go = (by: number): void => setPicked(waits[(index + by + waits.length) % waits.length]?.id ?? null);
  const step = 'rounded-[2px] px-1.5 hover:bg-hover hover:text-text';
  return (
    <div className="flex flex-col gap-1">
      <div data-testid="card-steps" className="flex items-center justify-end gap-1.5 font-mono text-[11px] text-faint">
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
    </div>
  );
}

export function DockedArea({ card, items = [], notes = [], handlers, children }: { card: ReactNode; items?: ReactNode[]; notes?: DockedNote[]; handlers?: HandlersRef; children: ReactNode }) {
  const own = useRef<CardHandlers | null>(null);
  const ref = handlers ?? own;
  const run = (event: Event, action: (current: CardHandlers) => boolean | void): boolean | void => {
    const current = ref.current;
    if (current === null || !boxEmpty(event)) return false;
    return action(current);
  };
  const keys = useKeyPart('Card', {
    'card.up': (event) => run(event, (current) => (inField(event) || current.up === undefined ? false : current.up())),
    'card.down': (event) => run(event, (current) => (inField(event) || current.down === undefined ? false : current.down())),
    'card.pick': (event) => run(event, (current) => (inField(event) || current.pick === undefined ? false : current.pick())),
    'card.number': (event) => run(event, (current) => !inField(event) && (event as KeyboardEvent).key === keyOf(event as KeyboardEvent) && current.number?.(Number((event as KeyboardEvent).key)) === true),
    'card.no': (event) => run(event, (current) => (current.no === undefined ? false : current.no())),
    'card.edit': () => {
      const edit = ref.current?.edit;
      if (edit === undefined) return false;
      edit();
    },
  });
  const area = useRef<HTMLDivElement | null>(null);
  const [typed, setTyped] = useState('');
  const setArea = useCallback(
    (element: HTMLDivElement | null) => {
      area.current = element;
      return keys(element);
    },
    [keys],
  );
  useEffect(() => {
    const root = area.current;
    if (root === null) return;
    const read = (): void => setTyped((root.querySelector(promptBox)?.textContent ?? '').trim());
    read();
    const observer = new MutationObserver(read);
    observer.observe(root, { subtree: true, childList: true, characterData: true });
    return () => observer.disconnect();
  }, []);
  const box = {
    typed,
    submit: () => area.current?.querySelector(promptBox)?.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', code: 'Enter', bubbles: true, cancelable: true })),
    fill: (text: string) => {
      const root = area.current?.querySelector<HTMLElement>(promptBox);
      if (root === null || root === undefined) return;
      root.focus();
      renderDraft(root, { parts: text === '' ? [] : [{ kind: 'text', text }], cursor: text.length });
      root.dispatchEvent(new Event('input', { bubbles: true }));
      setTyped(text.trim());
    },
  };
  return (
    <CardContext value={ref}>
      <BoxContext value={box}>
        <div ref={setArea} data-testid="docked-area" className="flex flex-col gap-2">
          {card}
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
