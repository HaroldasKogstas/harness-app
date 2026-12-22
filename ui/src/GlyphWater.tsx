import { createContext, use, useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { colorsVersion, onColors } from '@harness/protocol/color-scheme';
import type { GlyphWaterProps } from '@harness/extension-api';
import { defaultSettings, type VideoFit, type WaterLook } from '@harness/protocol/settings';
import { agentsSheet, ringEvent, startWater, whiplashSheet, type GlyphLook, type VideoClip } from '@harness/protocol/glyph-water';
import { bridge } from './bridge.ts';
import { openGl } from './glCanvas.ts';
import whiplash from './assets/whiplash.webp';
import agents from './assets/agents.webp';

export type VideoName = 'thinking' | 'agents';

const clips: Record<VideoName, VideoClip> = { thinking: { src: whiplash, ...whiplashSheet }, agents: { src: agents, ...agentsSheet } };

const swapMs = 700;

export const GlyphWaterLook = createContext<WaterLook | null>(defaultSettings.glyphWaterLook);

export function ringFrom(element: Element | null): void {
  element?.dispatchEvent(new Event(ringEvent, { bubbles: true }));
}

type GlyphsProps = GlyphWaterProps & { look: GlyphLook; testId: string; fit?: VideoFit; small?: boolean; dim?: number; clip?: VideoName };

function Glyphs({ look, testId, still = false, ring = false, className = '', fit = 'fill', small = false, dim = 1, clip = 'thinking' }: GlyphsProps) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const colors = useSyncExternalStore(onColors, colorsVersion);
  useEffect(() => {
    const element = canvas.current;
    return element === null ? undefined : startWater(element, { still, ring, look, video: clips[clip], fit, small, dim, onShown: bridge()?.onShown, open: openGl });
  }, [look, still, ring, fit, small, dim, colors, clip]);
  return <canvas key={`${look}-${still}-${ring}-${fit}-${small}-${dim}-${colors}-${clip}`} ref={canvas} aria-hidden="true" data-testid={testId} data-look={look} className={`glyph-water ${className}`} />;
}

export function GlyphWater({ look, ...props }: GlyphWaterProps & { look?: WaterLook }) {
  const chosen = use(GlyphWaterLook);
  const shown = look ?? chosen;
  return shown === null ? null : <Glyphs look={shown} testId="glyph-water" {...props} />;
}

export function ThinkingVideo({ block = false, fit = 'fill', className = '', clip = 'thinking' }: { block?: boolean; fit?: VideoFit; className?: string; clip?: VideoName }) {
  return <Glyphs look="video" testId={clip === 'agents' ? 'agents-video' : 'thinking-video'} fit={block ? 'fit' : fit} small={block} dim={block ? 1 : 0.8} className={className} clip={clip} />;
}

export function VideoSwap({ clip, block = false, fit = 'fill', className = '' }: { clip: VideoName; block?: boolean; fit?: VideoFit; className?: string }) {
  const [state, setState] = useState<{ clip: VideoName; leaving: VideoName | null }>({ clip, leaving: null });
  if (state.clip !== clip) setState({ clip, leaving: state.clip });
  useEffect(() => {
    if (state.leaving === null) return;
    const timer = setTimeout(() => setState((before) => ({ ...before, leaving: null })), swapMs);
    return () => clearTimeout(timer);
  }, [state.leaving, state.clip]);
  const { leaving } = state;
  return (
    <>
      {leaving !== null && <ThinkingVideo key={leaving} clip={leaving} block={block} fit={fit} className={className} />}
      <ThinkingVideo key={clip} clip={clip} block={block} fit={fit} className={leaving === null ? className : 'glyph-water-late'} />
    </>
  );
}
