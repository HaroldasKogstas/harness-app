import { Dialog } from '../Dialog.tsx';

export function UnityForkDialog({ device, onYes, onClose }: { device: string; onYes(): void; onClose(): void }) {
  return (
    <Dialog
      title="This is a Unity Project"
      small
      onClose={onClose}
      footer={
        <>
          <button type="button" onClick={onClose} className="btn btn-secondary">
            Cancel
          </button>
          <button type="button" autoFocus onClick={onYes} className="btn btn-primary">
            Make the worktree
          </button>
        </>
      }
    >
      <p className="text-muted">A new worktree makes Unity import the full Library again on {device}.</p>
    </Dialog>
  );
}
