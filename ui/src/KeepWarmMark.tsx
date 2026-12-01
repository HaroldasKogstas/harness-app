import { keepWarmText, type KeepWarmView } from '@harness/protocol/keep-warm';
import { Icon } from './icons.tsx';

export function KeepWarmMark({ view }: { view: KeepWarmView | undefined }) {
  if (view === undefined) return null;
  return (
    <span data-testid="keep-warm-mark" title={keepWarmText(view)} className={`flex-none ${view.blocked === null ? 'text-acc2' : 'text-faint'}`}>
      <Icon name="flame" className="size-3" />
    </span>
  );
}
