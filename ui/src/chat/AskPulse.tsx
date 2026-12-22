import { useLayoutEffect, useRef, useState, type RefObject } from 'react';
import type { OpenQuestion } from '@harness/protocol/chat';
import { askOutlines } from './askMark.ts';

const pulseMs = 2200;
const stillMs = 2000;

function pulse(element: SVGElement): Animation {
  const opacity = getComputedStyle(element).opacity;
  for (const running of element.getAnimations()) running.cancel();
  if (matchMedia('(prefers-reduced-motion: reduce)').matches) return element.animate({ opacity: [1, 1] }, stillMs);
  return element.animate([{ opacity }, { opacity: 1, offset: 0.2 }, { opacity: 0.25, offset: 0.45 }, { opacity: 1, offset: 0.65 }, { opacity: 0 }].map((frame) => ({ ...frame, easing: 'ease-in-out' })), pulseMs);
}

export function AskPulse({ content, ask, run, onEnd }: { content: RefObject<HTMLElement | null>; ask: OpenQuestion; run: number; onEnd(): void }) {
  const [outlines, setOutlines] = useState<string[]>([]);
  const mark = useRef<SVGSVGElement>(null);
  const end = useRef(onEnd);
  end.current = onEnd;

  useLayoutEffect(() => {
    const element = content.current;
    if (element === null) return;
    const observer = new ResizeObserver(() => setOutlines(askOutlines(element, ask)));
    observer.observe(element);
    return () => observer.disconnect();
  }, [ask]);

  useLayoutEffect(() => {
    if (mark.current !== null) pulse(mark.current).onfinish = () => end.current();
  }, [run]);

  return (
    <svg ref={mark} aria-hidden="true" data-testid="ask-mark" className="ask-mark">
      {outlines.map((path, index) => (
        <path key={index} d={path} />
      ))}
    </svg>
  );
}
