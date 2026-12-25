import { takesKeys } from './mode.ts';

const least = 120;

export function leaveWithKeyboard(): () => void {
  let size = { width: window.innerWidth, height: window.innerHeight };
  let closed = false;
  const resized = (): void => {
    const by = window.innerWidth === size.width ? window.innerHeight - size.height : 0;
    size = { width: window.innerWidth, height: window.innerHeight };
    if (Math.abs(by) >= least) closed = by > 0;
  };
  const focused = ({ target }: FocusEvent): void => {
    if (target instanceof Element && takesKeys(target)) closed = false;
  };
  const touched = ({ pointerType, target }: PointerEvent): void => {
    const field = document.activeElement;
    if (!closed || pointerType !== 'touch' || !(field instanceof HTMLElement) || field instanceof HTMLIFrameElement || !takesKeys(field)) return;
    if (!(target instanceof Node && field.contains(target))) field.blur();
  };
  window.addEventListener('resize', resized);
  document.addEventListener('focusin', focused);
  window.addEventListener('pointerdown', touched, true);
  return () => {
    window.removeEventListener('resize', resized);
    document.removeEventListener('focusin', focused);
    window.removeEventListener('pointerdown', touched, true);
  };
}
