import type { DialogProps } from '@harness/extension-api';
import { useDismiss } from './SessionMenu.tsx';

export function Dialog({ title, label = title, onClose, footer, wide = false, children }: DialogProps & { label?: string }) {
  const { ref } = useDismiss(onClose, { modal: true });
  return (
    <div className="no-drag fixed inset-0 z-50 grid place-items-center bg-field">
      <div ref={ref} role="dialog" aria-modal="true" aria-label={label} className={`pane flex max-h-[80vh] flex-col gap-3 overflow-y-auto p-4 text-[13px] ${wide ? 'w-[960px] max-w-[90vw]' : 'w-[640px] max-w-[90vw]'}`}>
        <h2 className="text-[14px] font-semibold">{title}</h2>
        {children}
        {footer !== undefined && <div className="flex justify-end gap-2 pt-1">{footer}</div>}
      </div>
    </div>
  );
}
