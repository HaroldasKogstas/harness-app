import { useLayoutEffect, useRef } from 'react';
import { colorsChanged } from '@harness/protocol/color-scheme';
import type { ColorScheme } from '@harness/protocol/settings';

export type Rgb = [number, number, number];
export type ColorToken = { start: number; end: number; rgb: Rgb; alpha: number };
export type ThemeVariable = [name: string, value: string];
export type SchemeColor = { key: string; group: string; name: string; uses: string[] };
type Scheme = Pick<ColorScheme, 'hue' | 'colors'>;

const tokenPattern = /#([0-9a-f]{8}|[0-9a-f]{6}|[0-9a-f]{3,4})\b|rgba?\(([^)]*)\)/gi;
const fixedMeaning = /^--(?:red|green|(?:chart|lane|graph|model|context|term)-.*)$/;

export function colorTokens(value: string): ColorToken[] {
  return [...value.matchAll(tokenPattern)].flatMap((match): ColorToken[] => {
    const start = match.index;
    const end = start + match[0].length;
    if (match[1] !== undefined) {
      const hex = match[1].length <= 4 ? [...match[1]].map((digit) => digit + digit).join('') : match[1];
      const byte = (at: number): number => Number.parseInt(hex.slice(at, at + 2), 16);
      return [{ start, end, rgb: [byte(0), byte(2), byte(4)], alpha: hex.length === 8 ? byte(6) / 255 : 1 }];
    }
    const parts = (match[2] ?? '').split(/[\s,/]+/).filter((part) => part !== '');
    const [r, g, b, a] = parts.map((part) => (part.endsWith('%') ? Number.parseFloat(part) / 100 : Number.parseFloat(part)));
    if (r === undefined || g === undefined || b === undefined) return [];
    return [{ start, end, rgb: [r, g, b], alpha: a ?? 1 }];
  });
}

const byteText = (value: number): string => Math.round(value).toString(16).padStart(2, '0');

export const hexOf = (rgb: Rgb): string => `#${rgb.map(byteText).join('')}`;

const tokenText = (rgb: Rgb, alpha: number): string => (alpha >= 1 ? hexOf(rgb) : `${hexOf(rgb)}${byteText(alpha * 255)}`);

const linear = (channel: number): number => {
  const value = channel / 255;
  return value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
};

const encoded = (value: number): number => 255 * (value <= 0.0031308 ? 12.92 * value : 1.055 * value ** (1 / 2.4) - 0.055);

export function toOklch(rgb: Rgb): [lightness: number, chroma: number, hue: number] {
  const [r, g, b] = rgb.map(linear) as Rgb;
  const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b);
  const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b);
  const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
  const a = 1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s;
  const bb = 0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s;
  return [0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s, Math.hypot(a, bb), ((Math.atan2(bb, a) * 180) / Math.PI + 360) % 360];
}

function linearOf(lightness: number, chroma: number, hue: number): Rgb {
  const a = chroma * Math.cos((hue * Math.PI) / 180);
  const b = chroma * Math.sin((hue * Math.PI) / 180);
  const l = (lightness + 0.3963377774 * a + 0.2158037573 * b) ** 3;
  const m = (lightness - 0.1055613458 * a - 0.0638541728 * b) ** 3;
  const s = (lightness - 0.0894841775 * a - 1.291485548 * b) ** 3;
  return [4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s, -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s, -0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s];
}

const inGamut = (rgb: Rgb): boolean => rgb.every((value) => value >= -1e-4 && value <= 1 + 1e-4);

export function fromOklch([lightness, chroma, hue]: [number, number, number]): Rgb {
  let low = 0;
  let high = chroma;
  if (inGamut(linearOf(lightness, chroma, hue))) low = chroma;
  else
    for (let step = 0; step < 24; step++) {
      const middle = (low + high) / 2;
      if (inGamut(linearOf(lightness, middle, hue))) low = middle;
      else high = middle;
    }
  return linearOf(lightness, low, hue).map((value) => Math.round(Math.min(255, Math.max(0, encoded(Math.min(1, Math.max(0, value))))))) as Rgb;
}

export function turnHue(rgb: Rgb, degrees: number): Rgb {
  const [lightness, chroma, hue] = toOklch(rgb);
  return fromOklch([lightness, chroma, (hue + degrees) % 360]);
}

export function inFamily(name: string, rgb: Rgb, accent: Rgb): boolean {
  if (fixedMeaning.test(name)) return false;
  const [, chroma, hue] = toOklch(rgb);
  const distance = Math.abs(((hue - toOklch(accent)[2] + 540) % 360) - 180);
  return chroma >= 0.04 && distance <= 40;
}

export const accentOf = (variables: readonly ThemeVariable[]): Rgb | undefined => colorTokens(variables.find(([name]) => name === '--acc')?.[1] ?? '')[0]?.rgb;

export function schemeColor(name: string, rgb: Rgb, scheme: Scheme, accent: Rgb | undefined): Rgb {
  const picked = scheme.colors[hexOf(rgb)];
  if (picked !== undefined) return colorTokens(picked)[0]?.rgb ?? rgb;
  return scheme.hue !== 0 && accent !== undefined && inFamily(name, rgb, accent) ? turnHue(rgb, scheme.hue) : rgb;
}

export function schemeValues(variables: readonly ThemeVariable[], scheme: Scheme): Record<string, string> {
  const accent = accentOf(variables);
  const values: Record<string, string> = {};
  for (const [name, value] of variables) {
    let text = value;
    for (const token of colorTokens(value).reverse()) {
      const next = schemeColor(name, token.rgb, scheme, accent);
      if (hexOf(next) !== hexOf(token.rgb)) text = text.slice(0, token.start) + tokenText(next, token.alpha) + text.slice(token.end);
    }
    if (text !== value) values[name] = text;
  }
  return values;
}

const longWords: Partial<Record<string, string>> = { bg: 'background', acc: 'accent', acc2: 'accent 2', arg: 'argument', grad: 'gradient', line2: 'line 2', term: 'terminal' };

export const readableName = (name: string): string => {
  const words = name
    .replace(/^--/, '')
    .split('-')
    .map((word) => longWords[word] ?? word)
    .join(' ');
  return words.charAt(0).toUpperCase() + words.slice(1);
};

export function schemeColors(variables: readonly ThemeVariable[]): SchemeColor[] {
  const found = new Map<string, SchemeColor>();
  for (const [name, value] of variables)
    for (const token of colorTokens(value)) {
      const key = hexOf(token.rgb);
      const known = found.get(key);
      if (known === undefined) found.set(key, { key, group: name.slice(2).split('-')[0] ?? '', name: readableName(name), uses: [name] });
      else if (!known.uses.includes(name)) known.uses.push(name);
    }
  return [...found.values()];
}

let theme: ThemeVariable[] = [];

export function themeVariables(): ThemeVariable[] {
  if (theme.length > 0) return theme;
  const found: ThemeVariable[] = [];
  const visit = (rules: CSSRuleList): void => {
    for (const rule of rules) {
      if (rule instanceof CSSStyleRule && rule.selectorText === ':root') {
        for (let index = 0; index < rule.style.length; index++) {
          const name = rule.style.item(index);
          if (name.startsWith('--')) found.push([name, rule.style.getPropertyValue(name).trim()]);
        }
      } else if (rule instanceof CSSGroupingRule) visit(rule.cssRules);
    }
  };
  for (const sheet of document.styleSheets) {
    try {
      visit(sheet.cssRules);
    } catch {
      continue;
    }
  }
  theme = found;
  return found;
}

export function useColorScheme(scheme: ColorScheme): void {
  const applied = useRef<string[]>([]);
  useLayoutEffect(() => {
    const root = document.documentElement;
    const values = scheme.on ? schemeValues(themeVariables(), scheme) : {};
    for (const name of applied.current) if (!(name in values)) root.style.removeProperty(name);
    for (const [name, value] of Object.entries(values)) root.style.setProperty(name, value);
    const changed = applied.current.length > 0 || Object.keys(values).length > 0;
    applied.current = Object.keys(values);
    if (changed) colorsChanged();
  }, [scheme.on, scheme.hue, JSON.stringify(scheme.colors)]);
}
