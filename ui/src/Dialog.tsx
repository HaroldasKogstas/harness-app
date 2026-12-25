import { useLayoutEffect, useState } from 'react';
import type { DialogProps } from '@harness/extension-api';
import { usePhone } from './compact/mode.ts';
import { Sheet } from './compact/Sheet.tsx';
import { useDismiss } from './SessionMenu.tsx';

type Props = DialogProps & { label?: string; inside?: boolean; small?: boolean };

export function Dialog(props: Props) {
  if (!usePhone()) return <WindowDialog {...props} />;
  const { title, label = title, onClose, footer, wide = false, children } = props;
  return (
    <Sheet label={label} title={title} onClose={onClose} full={wide} footer={footer}>
      <div className="sheet-content">{children}</div>
    </Sheet>
  );
}

function WindowDialog({ title, label = title, onClose, footer, wide = false, small = false, inside = false, children }: Props) {
  const { box, ref } = useDismiss(onClose, { modal: true });
  const [full, setFull] = useState(false);
  useLayoutEffect(() => {
    const element = box.current;
    if (element === null || typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(() => {
      const most = getComputedStyle(element).maxHeight;
      const room = most.endsWith('%') ? ((element.parentElement?.clientHeight ?? 0) * parseFloat(most)) / 100 : parseFloat(most);
      setFull(element.offsetHeight >= room - 1);
    });
    observer.observe(element);
    return () => observer.disconnect();
  }, [box]);
  return (
    <div className={`no-drag inset-0 grid place-items-center bg-field ${inside ? 'absolute z-40' : 'fixed z-50'}`}>
      <div ref={ref} role="dialog" aria-modal="true" aria-label={label} className={`pane flex flex-col gap-3 overflow-x-clip overflow-y-visible p-4 text-base ${inside ? 'max-h-[80%] max-w-[90%]' : 'max-h-[80vh] max-w-[90vw]'} ${wide ? 'w-[960px]' : small ? 'w-[460px]' : 'w-[640px]'}`}>
        <h2 className="flex-none text-md font-semibold break-words">{title}</h2>
        <div className={`-mx-4 -my-1 flex min-h-0 flex-col gap-3 px-4 py-1 ${full ? 'overflow-y-auto' : 'overflow-x-clip'}`}>{children}</div>
        {footer !== undefined && <div className="flex flex-none justify-end gap-2 pt-1">{footer}</div>}
      </div>
    </div>
  );
}
