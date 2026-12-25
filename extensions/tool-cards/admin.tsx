import type { ChatRendererProps } from '@harness/extension-api';

const str = (value: unknown): string => (typeof value === 'string' ? value.trim() : '');

export function Admin({ detail, open }: ChatRendererProps) {
  const command = str(detail.input.command);
  const reason = str(detail.input.reason);
  const folder = str(detail.input.cwd);
  return (
    <div data-testid="admin-card" className="flex flex-col gap-1 px-3 pb-2 pl-9 text-sm text-muted">
      {reason !== '' && <span className={open ? '' : 'truncate'}>{`Reason: ${reason}`}</span>}
      {open && (
        <pre className="max-h-60 overflow-auto rounded-[3px] bg-well px-3 py-2 font-mono text-sm leading-[1.55] whitespace-pre-wrap text-text [overflow-wrap:anywhere]">{command}</pre>
      )}
      {open && folder !== '' && <span className="font-mono text-xs text-faint">{folder}</span>}
    </div>
  );
}
