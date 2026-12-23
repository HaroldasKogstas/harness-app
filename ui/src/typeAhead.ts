const holdMs = 2000;

type Hold = { keys: KeyboardEvent[]; from: Element | null; boxes: ReadonlySet<EventTarget>; timer: number; ready: boolean };

let hold: Hold | null = null;

export const typing = (event: KeyboardEvent): boolean => event.key.length === 1 && !event.metaKey && !event.isComposing && ((!event.ctrlKey && !event.altKey) || event.getModifierState('AltGraph'));

export const editable = (element: Element | null): boolean => element instanceof HTMLTextAreaElement || (element instanceof HTMLInputElement && element.type !== 'checkbox' && element.type !== 'radio') || (element instanceof HTMLElement && element.isContentEditable);

function focused(event: FocusEvent): void {
  if (hold === null || !(event.target instanceof Element) || event.target === hold.from || hold.boxes.has(event.target) || !editable(event.target)) return;
  hold.ready = true;
  releaseSoon();
}

export function holdKeys(): void {
  if (hold !== null) clearTimeout(hold.timer);
  else window.addEventListener('focusin', focused, true);
  hold = { keys: hold?.keys ?? [], from: hold?.from ?? document.activeElement, boxes: hold?.boxes ?? new Set(document.querySelectorAll('[aria-label="Prompt"]')), timer: window.setTimeout(releaseKeys, holdMs), ready: false };
}

export function heldKey(event: KeyboardEvent): boolean {
  if (hold === null || event.type !== 'keydown') return false;
  if (hold.ready) {
    releaseKeys();
    return false;
  }
  if (!typing(event)) return false;
  hold.keys.push(event);
  event.preventDefault();
  event.stopPropagation();
  return true;
}

export function releaseSoon(): void {
  const current = hold;
  if (current !== null) setTimeout(() => { if (hold === current) releaseKeys(); });
}

export function takeHeld(): string {
  if (hold === null) return '';
  const { keys, timer } = hold;
  hold = null;
  clearTimeout(timer);
  window.removeEventListener('focusin', focused, true);
  return keys.map((key) => key.key).join('');
}

export function releaseKeys(): void {
  if (hold === null) return;
  const { keys, timer } = hold;
  hold = null;
  clearTimeout(timer);
  window.removeEventListener('focusin', focused, true);
  for (const key of keys) {
    const target = document.activeElement ?? document.body;
    const copy = new KeyboardEvent('keydown', { key: key.key, code: key.code, shiftKey: key.shiftKey, bubbles: true, cancelable: true, composed: true });
    if (target.dispatchEvent(copy) && editable(target)) document.execCommand('insertText', false, key.key);
  }
}
