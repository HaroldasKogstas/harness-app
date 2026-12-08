const target = new EventTarget();
let version = 0;

export function onColors(listener: () => void): () => void {
  target.addEventListener('change', listener);
  return () => target.removeEventListener('change', listener);
}

export const colorsVersion = (): number => version;

export function colorsChanged(): void {
  version++;
  target.dispatchEvent(new Event('change'));
}
