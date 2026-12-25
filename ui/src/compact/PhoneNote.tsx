import type { ListNote } from '../ListBar.tsx';

export function PhoneNote({ note, onGone }: { note: ListNote; onGone?: (() => void) | undefined }) {
  return (
    <div className="phone-note">
      <div role="status" className="phone-snack">
        <span className="my-2.5 mr-2 line-clamp-2 min-w-0 flex-1 [overflow-wrap:anywhere]">{note.text}</span>
        {note.undo !== undefined && (
          <button
            type="button"
            onClick={() => {
              note.undo?.();
              onGone?.();
            }}
          >
            Undo
          </button>
        )}
      </div>
    </div>
  );
}
