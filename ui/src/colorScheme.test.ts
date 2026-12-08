import { expect, test } from 'vitest';
import { colorTokens, hexOf, inFamily, schemeColors, schemeValues, toOklch, turnHue, type Rgb, type ThemeVariable } from './colorScheme.ts';

const theme: ThemeVariable[] = [
  ['--bg', '#0f0f0f'],
  ['--acc', '#f5733b'],
  ['--tint', 'rgba(245, 115, 59, .12)'],
  ['--grad', 'linear-gradient(90deg, #e6554f, #f5733b)'],
  ['--glow-dot-needs', '0 0 0 2px rgba(245, 115, 59, .16), 0 0 8px rgba(245, 115, 59, .5)'],
  ['--red', '#e6554f'],
  ['--green', '#78c18f'],
  ['--chart-2', '#d95926'],
  ['--chat-veil', 'color-mix(in srgb, var(--bg) 40%, transparent)'],
];

test('the color tokens of a value are each hex and rgb color, with its place and its alpha', () => {
  expect(colorTokens('#0f0f0f')).toEqual([{ start: 0, end: 7, rgb: [15, 15, 15], alpha: 1 }]);
  expect(colorTokens('#f5733b1f')[0]?.alpha).toBeCloseTo(0.12, 2);
  expect(colorTokens('#fff')[0]?.rgb).toEqual([255, 255, 255]);
  expect(colorTokens('0 0 8px rgba(245, 115, 59, .5)')).toEqual([{ start: 8, end: 30, rgb: [245, 115, 59], alpha: 0.5 }]);
  expect(colorTokens('rgb(245 115 59/.5)')[0]).toMatchObject({ rgb: [245, 115, 59], alpha: 0.5 });
  expect(colorTokens('linear-gradient(90deg, #e6554f, #f5733b)').map((token) => hexOf(token.rgb))).toEqual(['#e6554f', '#f5733b']);
  expect(colorTokens('color-mix(in srgb, var(--bg) 40%, transparent)')).toEqual([]);
  expect(colorTokens('120ms')).toEqual([]);
});

test('a hue turn keeps the lightness and the chroma, and a full turn or no turn gives the same color', () => {
  const accent: Rgb = [245, 115, 59];
  const [lightness, chroma, hue] = toOklch(accent);
  const [turnedLightness, turnedChroma, turnedHue] = toOklch(turnHue(accent, 90));
  expect(turnedLightness).toBeCloseTo(lightness, 2);
  expect(turnedChroma).toBeCloseTo(chroma, 1);
  expect(Math.round(turnedHue - hue)).toBe(90);
  expect(turnHue(accent, 0)).toEqual(accent);
  expect(turnHue([128, 128, 128], 120)).toEqual([128, 128, 128]);
});

test('the accent family holds the colors near the hue of the accent, and never a gray or a color with a fixed meaning', () => {
  const accent: Rgb = [245, 115, 59];
  expect(inFamily('--acc2', [244, 166, 131], accent)).toBe(true);
  expect(inFamily('--live', [255, 90, 54], accent)).toBe(true);
  expect(inFamily('--grad', [230, 85, 79], accent)).toBe(true);
  expect(inFamily('--text', [235, 235, 232], accent)).toBe(false);
  expect(inFamily('--red', [230, 85, 79], accent)).toBe(false);
  expect(inFamily('--chart-2', [217, 89, 38], accent)).toBe(false);
  expect(inFamily('--lane-1', [245, 115, 59], accent)).toBe(false);
  expect(inFamily('--something-blue', [57, 135, 229], accent)).toBe(false);
});

test('the scheme changes only the variables that it turns or picks, keeps each alpha, and with no hue and no pick changes nothing', () => {
  expect(schemeValues(theme, { hue: 0, colors: {} })).toEqual({});
  const turned = schemeValues(theme, { hue: 180, colors: {} });
  expect(Object.keys(turned)).toEqual(['--acc', '--tint', '--grad', '--glow-dot-needs']);
  expect(colorTokens(turned['--tint'] ?? '')[0]?.alpha).toBeCloseTo(0.12, 2);
  expect(turned['--glow-dot-needs']).toMatch(/^0 0 0 2px #[0-9a-f]{8}, 0 0 8px #[0-9a-f]{8}$/);
  const picked = schemeValues(theme, { hue: 0, colors: { '#f5733b': '#3366ff' } });
  expect(picked['--acc']).toBe('#3366ff');
  expect(picked['--tint']).toBe('#3366ff1f');
  expect(picked['--grad']).toBe('linear-gradient(90deg, #e6554f, #3366ff)');
  expect(picked['--red']).toBeUndefined();
  expect(schemeValues(theme, { hue: 180, colors: { '#f5733b': '#3366ff' } })['--acc']).toBe('#3366ff');
});

test('the list has each distinct color one time, with each variable that uses it, in the order of the file', () => {
  const colors = schemeColors(theme);
  expect(colors.map((color) => color.key)).toEqual(['#0f0f0f', '#f5733b', '#e6554f', '#78c18f', '#d95926']);
  expect(colors[1]).toEqual({ key: '#f5733b', group: 'acc', name: 'Accent', uses: ['--acc', '--tint', '--grad', '--glow-dot-needs'] });
  expect(colors[2]?.uses).toEqual(['--grad', '--red']);
});
