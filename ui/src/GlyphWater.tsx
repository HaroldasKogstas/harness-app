import { createContext, use, useEffect, useRef, useSyncExternalStore } from 'react';
import { colorsVersion, onColors } from '@harness/protocol/color-scheme';
import type { GlyphWaterProps } from '@harness/extension-api';
import { defaultSettings, type VideoFit, type WaterLook } from '@harness/protocol/settings';
import { ringEvent, startWater, type GlyphLook } from '@harness/protocol/glyph-water';
import { bridge } from './bridge.ts';
import whiplash from './assets/whiplash.webp';

export const GlyphWaterLook = createContext<WaterLook | null>(defaultSettings.glyphWaterLook);

export function ringFrom(element: Element | null): void {
  element?.dispatchEvent(new Event(ringEvent, { bubbles: true }));
}

type GlyphsProps = GlyphWaterProps & { look: GlyphLook; testId: string; fit?: VideoFit; small?: boolean; dim?: number };

function Glyphs({ look, testId, still = false, ring = false, className = '', fit = 'fill', small = false, dim = 1 }: GlyphsProps) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const colors = useSyncExternalStore(onColors, colorsVersion);
  useEffect(() => {
    const element = canvas.current;
    return element === null ? undefined : startWater(element, { still, ring, look, video: whiplash, fit, small, dim, onShown: bridge()?.onShown });
  }, [look, still, ring, fit, small, dim, colors]);
  return <canvas key={`${look}-${still}-${ring}-${fit}-${small}-${dim}-${colors}`} ref={canvas} aria-hidden="true" data-testid={testId} data-look={look} className={`glyph-water ${className}`} />;
}

export function GlyphWater({ look, ...props }: GlyphWaterProps & { look?: WaterLook }) {
  const chosen = use(GlyphWaterLook);
  const shown = look ?? chosen;
  return shown === null ? null : <Glyphs look={shown} testId="glyph-water" {...props} />;
}

export function ThinkingVideo({ block = false, fit = 'fill', className = '' }: { block?: boolean; fit?: VideoFit; className?: string }) {
  return <Glyphs look="video" testId="thinking-video" fit={block ? 'fit' : fit} small={block} dim={block ? 1 : 0.8} className={className} />;
}
