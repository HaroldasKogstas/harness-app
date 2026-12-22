import type { OpenQuestion } from '@harness/protocol/chat';
import { Icon } from '../icons.tsx';

export function questionsOf(lines: readonly string[]): string[] {
  const questions = lines.flatMap((line) => line.split(/(?<=[.!?])\s+/)).filter((sentence) => /\?[)\]"'*_”’]*$/.test(sentence));
  return questions.length > 0 ? questions : [...lines];
}

export function AskLine({ ask, onShow, onClose }: { ask: OpenQuestion; onShow(): void; onClose?(): void }) {
  const questions = questionsOf(ask.lines);
  return (
    <div role="status" data-testid="open-question" className="@container mb-2 h-8 rounded-[3px] border border-line2 bg-active text-[12.5px] leading-[18px]">
      <div className="flex h-full items-center gap-2 pr-[3px] pl-3">
        <Icon name="ask" className="size-3.5 flex-none text-acc" />
        <span className="flex-none text-muted @max-[520px]:hidden">{questions.length === 1 ? 'Open question' : `${questions.length} open questions`}</span>
        <span data-hover={ask.lines.join('\n')} className="min-w-0 flex-1 truncate text-text">
          {questions[0]}
        </span>
        <button type="button" className="btn btn-secondary h-6 flex-none px-3" onClick={onShow}>
          Show
        </button>
        {onClose !== undefined && (
          <button type="button" aria-label="Close" title="Close" onClick={onClose} className="grid size-6 flex-none place-items-center rounded-[3px] text-faint hover:bg-hover hover:text-text">
            <Icon name="x" className="size-3.5" />
          </button>
        )}
      </div>
    </div>
  );
}
