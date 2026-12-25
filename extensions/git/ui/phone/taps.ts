import type { MouseEvent } from 'react';

export const twiceMs = 350;

const reach = 16;

let last = { at: -Infinity, x: 0, y: 0 };

export function oneTap(event: MouseEvent<HTMLElement>): void {
  if (event.detail === 0) return;
  const { timeStamp: at, clientX: x, clientY: y } = event;
  const passed = at - last.at;
  const twice = passed > 0 && passed < twiceMs && Math.hypot(x - last.x, y - last.y) < reach;
  last = { at, x, y };
  if (!twice || (event.target instanceof Element && event.target.closest('[data-repeat], input, textarea') !== null)) return;
  event.preventDefault();
  event.stopPropagation();
}
