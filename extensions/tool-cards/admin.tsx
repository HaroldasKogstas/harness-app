import type { ChatRendererProps } from '@harness/extension-api';

const str = (value: unknown): string => (typeof value === 'string' ? value.trim() : '');

export function Admin({ detail, open }: ChatRendererProps) {
  const command = str(detail.input.command);
  const reason = str(detail.input.reason);
  const folder = str(detail.input.cwd);
  return (
    <div data-testid="admin-card" className="flex flex-col gap-1 px-3 pb-2 pl-[38px] text-[12px] text-muted">
      {reason !== '' && <span className={open ? '' : 'truncate'}>{`Reason: ${reason}`}</span>}
      {open && (
        <pre className="max-h-60 overflow-auto rounded-[2px] border border-line bg-well px-2 py-1.5 font-mono text-xs leading-[1.55] whitespace-pre-wrap text-text [overflow-wrap:anywhere]">{command}</pre>
      )}
      {open && folder !== '' && <span className="font-mono text-[11px] text-faint">{folder}</span>}
    </div>
  );
}
