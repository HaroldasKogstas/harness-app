import { useEffect, useRef, useState } from 'react';
import { layoutMode, touchFirst } from './mode.ts';

type Facts = { window: string; ratio: number; visual: string; mode: string; pointer: string };

const round = (value: number): number => Math.round(value * 10) / 10;

function read(): Facts {
  const visual = window.visualViewport;
  return {
    window: `${window.innerWidth} x ${window.innerHeight}`,
    ratio: Number(window.devicePixelRatio.toFixed(4)),
    visual: visual === null ? 'none' : `${round(visual.width)} x ${round(visual.height)}, top ${round(visual.offsetTop)}, scale ${round(visual.scale)}`,
    mode: document.documentElement.dataset['layout'] ?? layoutMode(window.innerWidth, window.innerHeight, touchFirst()),
    pointer: typeof window.matchMedia !== 'function' ? 'unknown' : `${window.matchMedia('(pointer: coarse)').matches ? 'coarse' : 'fine'}, ${window.matchMedia('(hover: hover)').matches ? 'hover' : 'no hover'}`,
  };
}

export function ScreenFacts({ build }: { build: string }) {
  const [facts, setFacts] = useState(read);
  useEffect(() => {
    const update = (): void => setFacts(read());
    const visual = window.visualViewport;
    window.addEventListener('resize', update);
    visual?.addEventListener('resize', update);
    visual?.addEventListener('scroll', update);
    return () => {
      window.removeEventListener('resize', update);
      visual?.removeEventListener('resize', update);
      visual?.removeEventListener('scroll', update);
    };
  }, []);
  return (
    <div data-testid="screen-facts" className="pointer-events-none fixed top-[calc(env(safe-area-inset-top)+56px)] right-2 z-[60] flex max-w-[min(360px,calc(100vw-16px))] flex-col rounded-[3px] border border-line2 bg-raised px-2 py-1 font-mono text-xs leading-[1.45] text-muted opacity-90">
      <p>window {facts.window} · ratio {facts.ratio}</p>
      <p>visual {facts.visual}</p>
      <p>
        layout {facts.mode} · {facts.pointer}
      </p>
      <p>build {build}</p>
      <p className="break-all text-faint">{navigator.userAgent}</p>
    </div>
  );
}

export function useTaps(count: number, run: () => void): () => void {
  const taps = useRef<number[]>([]);
  return () => {
    const now = Date.now();
    taps.current = [...taps.current.filter((at) => now - at < 2000), now];
    if (taps.current.length < count) return;
    taps.current = [];
    run();
  };
}
