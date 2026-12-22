import { useLayoutEffect, useState } from 'react';
import type { DialogProps } from '@harness/extension-api';
import { useDismiss } from './SessionMenu.tsx';

export function Dialog({ title, label = title, onClose, footer, wide = false, inside = false, children }: DialogProps & { label?: string; inside?: boolean }) {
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
      <div ref={ref} role="dialog" aria-modal="true" aria-label={label} className={`pane flex flex-col gap-3 overflow-x-clip overflow-y-visible p-4 text-[13px] ${inside ? 'max-h-[80%] max-w-[90%]' : 'max-h-[80vh] max-w-[90vw]'} ${wide ? 'w-[960px]' : 'w-[640px]'}`}>
        <h2 className="flex-none text-[14px] font-semibold">{title}</h2>
        <div className={`-mx-4 -my-1 flex min-h-0 flex-col gap-3 px-4 py-1 ${full ? 'overflow-y-auto' : 'overflow-x-clip'}`}>{children}</div>
        {footer !== undefined && <div className="flex flex-none justify-end gap-2 pt-1">{footer}</div>}
      </div>
    </div>
  );
}
