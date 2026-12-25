import { useState } from 'react';
import { Icon, type IconName } from '../icons.tsx';
import type { PickFrom } from '../remote/pick.ts';
import { touchFirst } from './mode.ts';
import { Sheet, SheetRow } from './Sheet.tsx';

const afterSheetMs = 40;

export function AddButton({ onFiles, onMark, onHistory, onStash }: { onFiles?: ((from: PickFrom) => void) | undefined; onMark(mark: '/' | '@'): void; onHistory(): void; onStash?: (() => void) | undefined }) {
  const [open, setOpen] = useState(false);
  const row = (icon: IconName, label: string, run: () => void, value?: string) => (
    <SheetRow
      icon={<Icon name={icon} />}
      label={label}
      value={value}
      onSelect={() => {
        setOpen(false);
        setTimeout(run, afterSheetMs);
      }}
    />
  );
  return (
    <>
      <button type="button" aria-label="Add to the Prompt" aria-haspopup="dialog" aria-expanded={open} onMouseDown={(event) => event.preventDefault()} onClick={() => setOpen(true)} className="line-button">
        <Icon name="plus" className="size-5" />
      </button>
      {open && (
        <Sheet label="Add to the Prompt" onClose={() => setOpen(false)}>
          {onFiles !== undefined && touchFirst() && row('camera', 'Camera', () => onFiles('camera'))}
          {onFiles !== undefined && touchFirst() && row('picture', 'Photos', () => onFiles('photos'))}
          {onFiles !== undefined && row('folder', 'Files', () => onFiles('files'))}
          {row('file', 'File of the Project', () => onMark('@'), '@')}
          {row('skill', 'Command or skill', () => onMark('/'), '/')}
          {row('hour', 'Earlier Prompts', onHistory)}
          {onStash !== undefined && row('update', 'Put the text aside', onStash)}
        </Sheet>
      )}
    </>
  );
}
