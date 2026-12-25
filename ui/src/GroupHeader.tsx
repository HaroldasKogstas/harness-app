import type { ProjectGroup, SessionState } from '@harness/protocol/sessions';
import { Icon } from './icons.tsx';
import { RenameField } from './RenameField.tsx';
import { StateDot } from './StateDot.tsx';

type Props = {
  group: ProjectGroup;
  count: number;
  open: boolean;
  urgent?: SessionState | undefined;
  waits?: { kind: string; count: number } | undefined;
  renaming: boolean;
  over: boolean;
  drop: boolean;
  line: 'top' | 'bottom' | null;
  onFold: (() => void) | null;
  onMenu(at: { x: number; y: number }): void;
  onRenamed(name: string | null): void;
  onOver(): void;
  onLeave(): void;
  onDrop(): void;
  drag?: { start(): void; end(): void };
};

export function GroupHeader({ group, count, open, urgent, waits, renaming, over, drop, line, onFold, onMenu, onRenamed, onOver, onLeave, onDrop, drag }: Props) {
  return (
    <div
      data-testid="group-header"
      data-urgent={waits?.kind}
      data-urgent-count={waits?.count}
      onDragOver={(event) => {
        if (!drop) return;
        event.preventDefault();
        onOver();
      }}
      onDragLeave={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget as Node | null)) onLeave();
      }}
      onDrop={(event) => {
        if (!drop) return;
        event.preventDefault();
        onDrop();
      }}
      onContextMenu={(event) => {
        event.preventDefault();
        onMenu({ x: event.clientX, y: event.clientY });
      }}
      className={`relative flex h-[26px] flex-none items-center gap-1 rounded-[3px] border ${over && line === null ? 'border-acc bg-acc/15' : 'border-transparent'}`}
    >
      {line !== null && <div data-testid="drop-line" className={`pointer-events-none absolute inset-x-0 h-0.5 bg-acc ${line === 'top' ? '-top-1' : '-bottom-1'}`} />}
      {renaming ? (
        <span className="flex min-w-0 flex-1 items-center gap-1.5 px-1">
          <RenameField name={group.name} label="Group name" onDone={onRenamed} />
        </span>
      ) : (
        <button
          type="button"
          tabIndex={-1}
          draggable={drag !== undefined}
          aria-expanded={onFold === null ? undefined : open}
          title={group.name}
          onDragStart={(event) => {
            event.dataTransfer.setData('application/x-harness-group', group.id);
            drag?.start();
          }}
          onDragEnd={() => drag?.end()}
          onClick={() => onFold?.()}
          className="module-head flex h-full min-w-0 flex-1 items-center gap-1.5 px-1 text-left"
        >
          <span className={`flex-none text-faint ${onFold === null ? 'invisible' : open ? '' : '-rotate-90'}`}>
            <Icon name="down" className="size-3" />
          </span>
          <span className="min-w-0 truncate text-sm font-semibold tracking-[0.02em] text-muted">{group.name}</span>
          <span data-testid="group-count" className="flex-none font-mono text-xs text-faint">
            {count}
          </span>
          {urgent !== undefined && <StateDot state={urgent} tasks={false} />}
          <span className="h-px min-w-3 flex-1 bg-line2" />
        </button>
      )}
      <button
        type="button"
        tabIndex={-1}
        aria-label="Group menu"
        title="Group menu"
        onClick={(event) => {
          const rect = event.currentTarget.getBoundingClientRect();
          onMenu({ x: rect.left, y: rect.bottom });
        }}
        className="grid size-[22px] flex-none place-items-center rounded-[3px] text-faint hover:bg-hover hover:text-text"
      >
        <Icon name="dots" className="size-[13px]" />
      </button>
    </div>
  );
}
