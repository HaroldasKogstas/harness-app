import { keepGoingText, type KeepGoingView } from '@harness/protocol/sessions';
import { Icon } from './icons.tsx';

export function KeepGoingMark({ view }: { view: KeepGoingView | undefined }) {
  if (view === undefined) return null;
  return (
    <span data-testid="keep-going-mark" title={keepGoingText(view)} className={`flex-none ${view.blocked === null && view.limit === null ? 'text-acc2' : 'text-faint'}`}>
      <Icon name="repeat" className="size-3" />
    </span>
  );
}
