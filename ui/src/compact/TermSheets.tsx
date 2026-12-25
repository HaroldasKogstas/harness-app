import { useEffect, useRef, useState } from 'react';
import { Dialog } from '../Dialog.tsx';
import { scrollerOf } from './useRowDrag.ts';

const linesShown = 1000;

export function PasteSheet({ onPaste, onClose }: { onPaste(text: string): void; onClose(): void }) {
  const [text, setText] = useState('');
  return (
    <Dialog
      title="Paste into the Terminal"
      onClose={onClose}
      footer={
        <>
          <button type="button" onClick={onClose} className="btn btn-secondary">
            Cancel
          </button>
          <button type="button" disabled={text === ''} onClick={() => onPaste(text)} className="btn btn-primary">
            Paste
          </button>
        </>
      }
    >
      <textarea aria-label="Text for the Terminal" autoFocus rows={3} spellCheck={false} autoCapitalize="off" autoComplete="off" placeholder="Hold here, then tap Paste" value={text} onChange={(event) => setText(event.target.value)} className="field field-sizing-content max-h-60 resize-none font-mono" />
    </Dialog>
  );
}

export function OutputSheet({ text, onClose }: { text: string; onClose(): void }) {
  const box = useRef<HTMLPreElement>(null);
  const lines = text.split('\n');
  const cut = lines.length > linesShown;
  useEffect(() => {
    const scroller = box.current === null ? null : scrollerOf(box.current);
    if (scroller !== null) scroller.scrollTop = scroller.scrollHeight;
  }, []);
  return (
    <Dialog title="Select text" wide onClose={onClose}>
      {cut && <p className="text-sm text-faint">{`The last ${linesShown.toLocaleString('en-US')} lines. "Copy the output" has all of them.`}</p>}
      <pre ref={box} data-testid="terminal-text" className="font-mono text-sm [overflow-wrap:anywhere] whitespace-pre-wrap select-text">
        {(cut ? lines.slice(-linesShown) : lines).join('\n')}
      </pre>
    </Dialog>
  );
}
