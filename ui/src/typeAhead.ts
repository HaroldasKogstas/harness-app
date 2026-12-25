const holdMs = 2000;

export const historyMs = 400;

type Hold = { keys: KeyboardEvent[]; from: Element | null; boxes: ReadonlySet<EventTarget>; timer: number; ready: boolean; terminal: boolean };

let hold: Hold | null = null;

const terminalKeys: Readonly<Record<string, string>> = { Enter: '\r', Backspace: '\x7f' };

export const typing = (event: KeyboardEvent): boolean => event.key.length === 1 && !event.metaKey && !event.isComposing && ((!event.ctrlKey && !event.altKey) || event.getModifierState('AltGraph'));

export const editable = (element: Element | null): boolean => element instanceof HTMLTextAreaElement || (element instanceof HTMLInputElement && element.type !== 'checkbox' && element.type !== 'radio') || (element instanceof HTMLElement && element.isContentEditable);

export const takesNoText = (target: EventTarget | null): boolean => target === document.body || (target instanceof HTMLButtonElement && !target.hasAttribute('role'));

function focused(event: FocusEvent): void {
  if (hold === null || !(event.target instanceof Element) || event.target === hold.from || hold.boxes.has(event.target) || !editable(event.target)) return;
  hold.ready = true;
  releaseSoon();
}

export function holdKeys(ms = holdMs, terminal = false): void {
  if (hold !== null) clearTimeout(hold.timer);
  else window.addEventListener('focusin', focused, true);
  const from = document.activeElement;
  if (from instanceof HTMLIFrameElement) from.blur();
  hold = { keys: hold?.keys ?? [], from: hold?.from ?? from, boxes: hold?.boxes ?? new Set(document.querySelectorAll('[aria-label="Prompt"], [aria-label^="Prompt for "]')), timer: window.setTimeout(releaseKeys, ms), ready: false, terminal };
}

export function heldKey(event: KeyboardEvent): boolean {
  if (hold === null || event.type !== 'keydown') return false;
  if (hold.ready) {
    releaseKeys();
    return false;
  }
  if (!typing(event) && !(hold.terminal && event.key in terminalKeys && !event.ctrlKey && !event.altKey && !event.shiftKey && !event.metaKey)) return false;
  hold.keys.push(event);
  event.preventDefault();
  event.stopPropagation();
  return true;
}

export function releaseSoon(): void {
  const current = hold;
  if (current !== null) setTimeout(() => { if (hold === current) releaseKeys(); });
}

export const holding = (): boolean => hold !== null;

export function takeHeld(): string {
  if (hold === null) return '';
  const { keys } = hold;
  hold.keys = [];
  releaseKeys();
  return keys.map((key) => terminalKeys[key.key] ?? key.key).join('');
}

export const takeForTerminal = (): string => (hold?.terminal === true ? takeHeld() : '');

const putKey = (key: string, given?: KeyboardEvent): void => {
  const target = document.activeElement ?? document.body;
  const copy = new KeyboardEvent('keydown', { key, ...(given === undefined ? {} : { code: given.code, shiftKey: given.shiftKey }), bubbles: true, cancelable: true, composed: true });
  if (target.dispatchEvent(copy) && editable(document.activeElement)) document.execCommand('insertText', false, key);
};

export function giveKeys(text: string): void {
  if (hold !== null) hold.keys.unshift(...[...text].map((key) => new KeyboardEvent('keydown', { key })));
  else for (const key of text) putKey(key);
}

export function releaseKeys(): void {
  if (hold === null) return;
  const { keys, timer, from } = hold;
  hold = null;
  clearTimeout(timer);
  window.removeEventListener('focusin', focused, true);
  if (from instanceof HTMLIFrameElement && document.activeElement === document.body) from.focus();
  for (const key of keys) if (!(key.key in terminalKeys)) putKey(key.key, key);
}
