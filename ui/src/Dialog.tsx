import type { DialogProps } from '@harness/extension-api';
import { useDismiss } from './SessionMenu.tsx';

export function Dialog({ title, label = title, onClose, footer, wide = false, inside = false, children }: DialogProps & { label?: string; inside?: boolean }) {
  const { ref } = useDismiss(onClose, { modal: true });
  return (
    <div className={`no-drag inset-0 grid place-items-center bg-field ${inside ? 'absolute z-40' : 'fixed z-50'}`}>
      <div ref={ref} role="dialog" aria-modal="true" aria-label={label} className={`pane flex flex-col gap-3 overflow-y-auto p-4 text-[13px] ${inside ? 'max-h-[80%] max-w-[90%]' : 'max-h-[80vh] max-w-[90vw]'} ${wide ? 'w-[960px]' : 'w-[640px]'}`}>
        <h2 className="text-[14px] font-semibold">{title}</h2>
        {children}
        {footer !== undefined && <div className="flex justify-end gap-2 pt-1">{footer}</div>}
      </div>
    </div>
  );
}
