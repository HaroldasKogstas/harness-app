import type { ChatAsked, ChatQuestion } from '@harness/protocol/chat';
import { Icon } from '../icons.tsx';
import { Mark } from '../controls.tsx';
import { useFold } from './folds.ts';
import { Stamp } from './Stamp.tsx';

const states = { waits: 'Waits for your answer', answered: 'Answered', 'not-answered': 'Not answered' } as const;

const stateColors = { waits: 'text-acc2', answered: 'text-green', 'not-answered': 'text-faint' } as const;

function Asked({ asked, fold, partly }: { asked: ChatAsked; fold: string | null; partly: boolean }) {
  const [open, setOpen] = useFold('question-options', fold ?? '', fold === null);
  const answer = asked.answer;
  const picked = new Set(answer?.picked ?? []);
  const others = asked.options.filter((option) => !picked.has(option.label)).length;
  const kind = asked.multiSelect ? 'check' : 'radio';
  return (
    <div data-testid="asked" className="flex flex-col gap-2 border-t border-line px-3.5 py-2.5 first:border-t-0">
      <div className="flex items-baseline gap-2.5">
        {asked.header !== '' && <span className="step-chip flex-none">{asked.header}</span>}
        <p className="min-w-0 text-[13.5px] leading-normal font-medium text-text [overflow-wrap:anywhere]">{asked.question}</p>
      </div>
      <div className="flex flex-col gap-1">
        {asked.options.map(
          (option) =>
            (open || picked.has(option.label)) && (
              <div key={option.label} data-testid="asked-option" data-on={picked.has(option.label) || undefined} className="asked-option">
                <Mark kind={kind} on={picked.has(option.label)} />
                <span className="flex min-w-0 flex-col gap-0.5 [overflow-wrap:anywhere]">
                  <span>{option.label}</span>
                  {option.description !== '' && <span className={`text-[12.5px] ${picked.has(option.label) ? 'text-muted' : 'text-faint'}`}>{option.description}</span>}
                </span>
              </div>
            ),
        )}
        {answer?.text != null && (
          <div data-testid="asked-text" data-on className="asked-option">
            <Mark kind={kind} on />
            <span className="flex min-w-0 flex-col gap-0.5">
              <span className="text-[11px] text-faint">Your answer</span>
              <span className="whitespace-pre-wrap [overflow-wrap:anywhere]">{answer.text}</span>
            </span>
          </div>
        )}
        {answer?.note != null && (
          <p data-testid="asked-note" className="pl-3 text-[13px] whitespace-pre-wrap text-text [overflow-wrap:anywhere]">
            <span className="text-faint">Your note: </span>
            {answer.note}
          </p>
        )}
        {answer === null && partly && <p className="pl-3 font-mono text-[11.5px] text-faint">Not answered</p>}
        {fold !== null && others > 0 && (
          <button type="button" aria-expanded={open} onClick={() => setOpen(!open)} className="flex items-center gap-1 self-start pl-3 font-mono text-[11px] text-faint hover:text-text">
            <Icon name="right" className={`size-2.5 transition-transform ${open ? 'rotate-90' : ''}`} />
            {open ? 'Hide the options' : `${others}${answer === null ? '' : ' other'} option${others === 1 ? '' : 's'}`}
          </button>
        )}
      </div>
    </div>
  );
}

export function Question({ item }: { item: ChatQuestion }) {
  const count = item.questions.length;
  const fold = (index: number): string | null => (count > 1 ? `${item.id}:${index}` : null);
  return (
    <div data-testid="question" data-find={item.id} data-state={item.state} className="asked flex flex-col">
      <div className="flex min-h-9 flex-wrap items-center gap-x-2 gap-y-0.5 border-b border-line px-3.5 py-1.5 text-[12.5px] text-muted">
        <Icon name="ask" className="size-3.5 flex-none text-acc" />
        <b className="font-semibold text-text">{`Claude ${item.state === 'waits' ? 'asks' : 'asked'} ${count === 1 ? 'a question' : `${count} questions`}`}</b>
        {item.time !== null && (
          <span className="font-mono text-[11px] text-faint">
            <Stamp iso={item.time} testId="asked-time" />
          </span>
        )}
        <span data-testid="asked-state" className={`ml-auto font-mono text-[11px] ${stateColors[item.state]}`}>
          {states[item.state]}
        </span>
      </div>
      <div className="flex flex-col">
        {item.questions.map((asked, index) => (
          <Asked key={index} asked={asked} fold={fold(index)} partly={item.state === 'answered'} />
        ))}
      </div>
      {item.note !== null && (
        <p data-testid="asked-words" className="border-t border-line px-3.5 py-2 text-[13px] whitespace-pre-wrap text-text [overflow-wrap:anywhere]">
          <span className="text-faint">You also wrote: </span>
          {item.note}
        </p>
      )}
    </div>
  );
}
