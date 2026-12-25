import type { Terminal } from '@xterm/xterm';
import { touchFirst } from './mode.ts';

const slop = 8;

const slowest = 0.03;

const decay = 0.0025;

const softKey = 229;

const rubOut = '\x7f';

export function changeOf(before: string, after: string): { gone: number; text: string } {
  const [old, now] = [[...before], [...after]];
  let same = 0;
  while (same < old.length && old[same] === now[same]) same += 1;
  return { gone: old.length - same, text: now.slice(same).join('') };
}

export function typeByTouch(element: HTMLElement, terminal: Terminal): () => void {
  const area = terminal.textarea;
  if (area === undefined || !touchFirst()) return () => {};
  area.setAttribute('autocomplete', 'off');
  let before = area.value;
  const own = (event: Event): void => event.stopPropagation();
  const key = (event: KeyboardEvent): void => {
    if (event.keyCode === softKey) event.stopPropagation();
  };
  const note = (): void => {
    before = area.value;
  };
  const take = (event: Event): void => {
    event.stopPropagation();
    const { gone, text } = changeOf(before, area.value);
    before = area.value;
    if (gone > 0) terminal.input(rubOut.repeat(gone));
    if (text === '\n') terminal.input('\r');
    else if (text.includes('\n')) terminal.paste(text);
    else if (text !== '') terminal.input(text);
  };
  const sent = terminal.onData((data) => {
    if (data.charCodeAt(0) < 32 && area.value !== '') area.value = '';
  });
  element.addEventListener('keydown', key, true);
  element.addEventListener('beforeinput', note, true);
  element.addEventListener('input', take, true);
  for (const kind of ['compositionstart', 'compositionupdate', 'compositionend']) element.addEventListener(kind, own, true);
  return () => {
    sent.dispose();
    element.removeEventListener('keydown', key, true);
    element.removeEventListener('beforeinput', note, true);
    element.removeEventListener('input', take, true);
    for (const kind of ['compositionstart', 'compositionupdate', 'compositionend']) element.removeEventListener(kind, own, true);
  };
}

export function scrollByTouch(element: HTMLElement, terminal: Terminal): () => void {
  let last: { x: number; y: number; at: number } | null = null;
  let scrolls = false;
  let speed = 0;
  let rest = 0;
  let frame = 0;
  const move = (pixels: number, at: { x: number; y: number }): void => {
    const row = element.clientHeight / terminal.rows;
    rest += pixels / row;
    const lines = Math.trunc(rest);
    if (lines === 0) return;
    rest -= lines;
    if (terminal.buffer.active.type === 'normal' && terminal.modes.mouseTrackingMode === 'none') return terminal.scrollLines(lines);
    const target = element.querySelector('.xterm-screen') ?? element;
    for (let line = 0; line < Math.abs(lines); line++) target.dispatchEvent(new WheelEvent('wheel', { deltaY: Math.sign(lines), deltaMode: WheelEvent.DOM_DELTA_LINE, clientX: at.x, clientY: at.y, bubbles: true, cancelable: true }));
  };
  const begin = (event: TouchEvent): void => {
    cancelAnimationFrame(frame);
    const touch = event.touches[0];
    last = event.touches.length !== 1 || touch === undefined ? null : { x: touch.clientX, y: touch.clientY, at: event.timeStamp };
    scrolls = false;
    speed = 0;
    rest = 0;
  };
  const drag = (event: TouchEvent): void => {
    const touch = event.touches[0];
    if (last === null || touch === undefined) return;
    const by = last.y - touch.clientY;
    if (!scrolls && Math.abs(by) < slop) return;
    scrolls = true;
    event.preventDefault();
    const passed = event.timeStamp - last.at;
    if (passed > 0) speed = by / passed;
    last = { x: touch.clientX, y: touch.clientY, at: event.timeStamp };
    move(by, last);
  };
  const end = (event: TouchEvent): void => {
    const at = last;
    last = null;
    if (!scrolls || at === null || event.timeStamp - at.at > 80) return;
    let before = performance.now();
    const glide = (now: number): void => {
      const passed = now - before;
      before = now;
      speed *= Math.exp(-decay * passed);
      if (Math.abs(speed) < slowest) return;
      move(speed * passed, at);
      frame = requestAnimationFrame(glide);
    };
    frame = requestAnimationFrame(glide);
  };
  element.addEventListener('touchstart', begin, { passive: true });
  element.addEventListener('touchmove', drag, { passive: false });
  element.addEventListener('touchend', end);
  element.addEventListener('touchcancel', end);
  return () => {
    cancelAnimationFrame(frame);
    element.removeEventListener('touchstart', begin);
    element.removeEventListener('touchmove', drag);
    element.removeEventListener('touchend', end);
    element.removeEventListener('touchcancel', end);
  };
}
