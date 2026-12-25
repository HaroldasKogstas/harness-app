let marked: Element | null = null;

export const dropLook = 'data-drop:outline data-drop:outline-1 data-drop:-outline-offset-1 data-drop:outline-acc';

export function markDrop(element: Element | null): void {
  if (marked === element) return;
  marked?.removeAttribute('data-drop');
  marked = element;
  marked?.setAttribute('data-drop', '');
}

export function leaveDrop(event: { currentTarget: Element; relatedTarget: EventTarget | null }): void {
  if (marked === event.currentTarget && !event.currentTarget.contains(event.relatedTarget as Node | null)) markDrop(null);
}
