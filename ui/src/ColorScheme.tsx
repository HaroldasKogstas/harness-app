import { isDefault, type ColorScheme, type PageSettings } from '@harness/protocol/settings';
import { Range, Switch } from './controls.tsx';
import { accentOf, colorTokens, hexOf, readableName, schemeColor, schemeColors, themeVariables, type SchemeColor } from './colorScheme.ts';
import type { Change, Row } from './SettingsPage.tsx';

const hint = 'Colors the page of the Harness. The title bar buttons, the Starting page, and the tray icon keep their colors. If a pick makes the app hard to use, turn this switch off, or set "on" of "colorScheme" to false in settings.json of the data folder.';

function SingleColors({ scheme, onChange }: { scheme: ColorScheme; onChange(colors: ColorScheme['colors']): void }) {
  const variables = themeVariables();
  const accent = accentOf(variables);
  const groups = new Map<string, SchemeColor[]>();
  for (const color of schemeColors(variables)) groups.set(color.group, [...(groups.get(color.group) ?? []), color]);
  const without = (key: string): ColorScheme['colors'] => Object.fromEntries(Object.entries(scheme.colors).filter(([each]) => each !== key));
  return (
    <div className="flex flex-col gap-1.5">
      {[...groups].map(([group, colors]) => (
        <div key={group} role="group" aria-label={readableName(group)} className="flex flex-wrap items-center gap-x-5 gap-y-1">
          <span className="w-28 flex-none text-faint">{readableName(group)}</span>
          {colors.map((color) => {
            const shown = hexOf(schemeColor(color.uses[0] ?? '', colorTokens(color.key)[0]?.rgb ?? [0, 0, 0], scheme, accent));
            return (
              <span key={color.key} title={color.uses.join(', ')} className="flex items-center gap-1.5">
                <input type="color" aria-label={`Color of ${color.name}`} className="h-6 w-10 cursor-pointer bg-transparent" value={shown} onChange={(event) => onChange({ ...scheme.colors, [color.key]: event.target.value })} />
                {color.name !== readableName(group) && color.name}
                <span className="text-faint">{color.name === readableName(group) ? '' : '· '} {color.uses.length === 1 ? '1 use' : `${color.uses.length} uses`}</span>
                {scheme.colors[color.key] !== undefined && (
                  <button type="button" aria-label={`Reset ${color.name}`} className="btn btn-plain h-6 text-muted" onClick={() => onChange(without(color.key))}>
                    Reset
                  </button>
                )}
              </span>
            );
          })}
        </div>
      ))}
    </div>
  );
}

export function colorRows(settings: PageSettings, change: Change): Row[] {
  const scheme = settings.colorScheme;
  const set = (next: Partial<ColorScheme>): void => {
    const merged = { ...scheme, ...next };
    change('colorScheme', isDefault('colorScheme', merged) ? undefined : merged);
  };
  const custom = Object.keys(scheme.colors).length > 0;
  const rows: Row[] = [
    {
      name: 'Custom color scheme',
      words: 'Hue, Single colors, Reset all, theme, accent',
      note: hint,
      changed: scheme.on,
      reset: () => set({ on: false }),
      control: (
        <>
          <Switch label="Custom color scheme" checked={scheme.on} onChange={(on) => set({ on })} />
        </>
      ),
    },
  ];
  if (!scheme.on) return rows;
  return [
    ...rows,
    {
      name: 'Hue',
      changed: scheme.hue !== 0,
      reset: () => set({ hue: 0 }),
      control: (
        <>
          <Range slow label="Hue" min={0} max={359} value={scheme.hue} onChange={(hue) => set({ hue })} className="w-[240px]" />
          <span className="font-mono text-[11.5px] text-muted">{scheme.hue}°</span>
        </>
      ),
      note: 'Turns the orange and red colors of the theme. Grays and the colors of states, diffs, and charts stay.',
    },
    { name: 'Single colors', changed: custom, reset: () => set({ colors: {} }), control: <SingleColors scheme={scheme} onChange={(colors) => set({ colors })} /> },
    {
      name: 'Reset all',
      changed: false,
      control: (
        <button type="button" className="btn btn-secondary" disabled={scheme.hue === 0 && !custom} onClick={() => set({ hue: 0, colors: {} })}>
          Reset all
        </button>
      ),
    },
  ];
}
