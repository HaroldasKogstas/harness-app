import type { ChatSideQuestion } from '@harness/protocol/chat';
import { Icon } from '../icons.tsx';
import { Spinner } from '../Spinner.tsx';
import { fullTime, stamp } from '@harness/protocol/when';
import { useFold } from './folds.ts';
import { modelName } from './format.ts';
import { Markdown } from './Markdown.tsx';

export const sideLabel = (model: string | null, effort: string | null): string => [model === null ? null : modelName(model), effort].filter((part) => part !== null).join(' · ');

export function SideQuestion({ row }: { row: ChatSideQuestion }) {
  const [open, setOpen] = useFold('side-question', row.id);
  const iso = new Date(row.at).toISOString();
  const label = sideLabel(row.model, row.effort);
  return (
    <div data-testid="side-question" className="rounded-[3px] border border-line2 bg-raised">
      <button type="button" aria-expanded={open} onClick={() => setOpen(!open)} className="flex h-8 w-full min-w-0 items-center gap-2 px-3 text-left text-[12.5px] text-muted hover:text-text">
        <Icon name="sideAsk" className="size-3.5 flex-none text-acc2" />
        <span className="flex-none font-semibold text-text">Side question</span>
        <span className="min-w-0 flex-1 truncate">{row.question}</span>
        {row.running && <Spinner />}
        {row.error !== null && <span className="flex-none text-[11.5px] text-red">No answer</span>}
        <span title={fullTime(iso)} className="flex-none font-mono text-[11px] text-faint">
          {stamp(iso)}
        </span>
        <Icon name="down" className={`size-3 flex-none text-faint transition-transform ${open ? 'rotate-180' : ''}`} />
      </button>
      {open && (
        <div className="flex flex-col gap-2 border-t border-line2 px-3.5 py-3">
          <p className="self-end rounded-[3px] border border-line2 bg-bubble px-2.5 py-1.5 text-[12.5px] whitespace-pre-wrap text-text [overflow-wrap:anywhere]">{row.question}</p>
          {row.answer !== null ? (
            <Markdown text={row.answer} className="type-prose leading-[1.6] text-text" />
          ) : row.running ? (
            <div role="status" className="flex items-center gap-2 text-[12.5px] text-muted">
              <Spinner />
              <span>The agent answers on the side</span>
            </div>
          ) : (
            <p className="text-[12.5px] text-red">{row.error}</p>
          )}
          {row.answer !== null && label !== '' && <span className="font-mono text-[11px] text-faint">{`Answered by ${label}`}</span>}
        </div>
      )}
    </div>
  );
}
