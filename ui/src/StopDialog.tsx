import { Dialog } from './Dialog.tsx';

export function StopDialog({ onStop, onClose }: { onStop(): void; onClose(): void }) {
  return (
    <Dialog
      title="Stop Claude?"
      small
      inside
      onClose={onClose}
      footer={
        <>
          <button type="button" onClick={onClose} className="btn btn-secondary">
            Cancel
          </button>
          <button type="button" autoFocus onClick={onStop} className="btn btn-primary">
            Stop
          </button>
        </>
      }
    >
      <p className="text-muted">Claude stops the running Turn and keeps its work so far. The chat marks the Turn "Stopped by you".</p>
    </Dialog>
  );
}
