import type { MouseEvent } from 'react';

export type Point = { x: number; y: number };

export const imageFile = /\.(png|jpe?g|gif|webp|bmp|avif)$/i;

const ownMenu = 'a[href], img, video, audio, input, textarea, [contenteditable]:not([contenteditable="false"])';

export const rightClick =
  (open: ((at: Point, target: Element) => void) | undefined) =>
  (event: MouseEvent): void => {
    const { target } = event;
    if (open === undefined || event.defaultPrevented || !(target instanceof Element) || target.closest(ownMenu) !== null || window.getSelection()?.isCollapsed === false) return;
    event.preventDefault();
    open({ x: event.clientX, y: event.clientY }, target);
  };

export const codeAt = (target: Element): string | null => {
  const lines = target.closest('.code-block')?.querySelectorAll('.code-line');
  return lines === undefined || lines.length === 0 ? null : [...lines].map((line) => line.textContent).join('\n');
};
