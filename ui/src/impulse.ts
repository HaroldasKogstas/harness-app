import { useLayoutEffect, useRef } from 'react';

function end(event: Event): void {
  const element = event.currentTarget as Element;
  if (event.target !== element || (event as AnimationEvent).animationName !== 'impulse') return;
  element.removeAttribute('data-impulse');
  element.removeEventListener('animationend', end);
}

export function play(element: Element): void {
  if (element.hasAttribute('data-impulse')) {
    element.removeAttribute('data-impulse');
    void element.getBoundingClientRect();
  }
  element.setAttribute('data-impulse', '');
  element.addEventListener('animationend', end);
}

export function useImpulse(key: string | null | undefined, selector: (key: string) => string): void {
  const last = useRef(key);
  const shown = useRef<Element[]>([]);
  useLayoutEffect(() => {
    const before = last.current;
    last.current = key;
    if (before === undefined || key === undefined || key === null || key === before) return;
    const next = [...document.querySelectorAll(selector(key))];
    for (const element of shown.current) if (!next.includes(element)) element.removeAttribute('data-impulse');
    shown.current = next;
    for (const element of next) play(element);
  }, [key]);
}
