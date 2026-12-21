import { useId, type CSSProperties, type ReactNode } from 'react';
import { deviceColor, deviceColors } from '@harness/protocol/devices';

const shapes = {
  tower: (
    <>
      <rect width="14" height="20" x="5" y="2" rx="2" />
      <path d="M9 6h6M9 10h6M15 16h.01" />
    </>
  ),
  desktop: (
    <>
      <rect width="20" height="14" x="2" y="3" rx="2" />
      <path d="M8 21h8M12 17v4" />
    </>
  ),
  'all-in-one': (
    <>
      <rect width="20" height="15" x="2" y="2" rx="2" />
      <path d="M2 13h20M9 21l1-4h4l1 4M7 21h10" />
    </>
  ),
  laptop: (
    <>
      <path d="M18 5a2 2 0 0 1 2 2v8.526a2 2 0 0 0 .212.897l1.068 2.127a1 1 0 0 1-.9 1.45H3.62a1 1 0 0 1-.9-1.45l1.068-2.127A2 2 0 0 0 4 15.526V7a2 2 0 0 1 2-2z" />
      <path d="M20.054 15.987H3.946" />
    </>
  ),
  'gaming-laptop': (
    <>
      <path d="M18 5a2 2 0 0 1 2 2v8.526a2 2 0 0 0 .212.897l1.068 2.127a1 1 0 0 1-.9 1.45H3.62a1 1 0 0 1-.9-1.45l1.068-2.127A2 2 0 0 0 4 15.526V7a2 2 0 0 1 2-2z" />
      <path d="M20.054 15.987H3.946M8 10.5h4M10 8.5v4M14.5 9.5h.01M16 11.5h.01" />
    </>
  ),
  'mini-pc': (
    <>
      <rect width="18" height="9" x="3" y="8" rx="2" />
      <path d="M7 12.5h.01M11 12.5h6M6 20h12" />
    </>
  ),
  workstation: (
    <>
      <rect width="13" height="10" x="2" y="4" rx="1.5" />
      <path d="M6 18h5M8.5 14v4" />
      <rect width="5" height="16" x="17" y="4" rx="1" />
      <path d="M19.5 8h.01" />
    </>
  ),
  server: (
    <>
      <rect width="20" height="8" x="2" y="2" rx="2" />
      <rect width="20" height="8" x="2" y="14" rx="2" />
      <path d="M6 6h.01M6 18h.01" />
    </>
  ),
  terminal: (
    <>
      <rect width="20" height="16" x="2" y="4" rx="2" />
      <path d="m6 9 3 3-3 3M12 15h5" />
    </>
  ),
  phone: (
    <>
      <rect width="14" height="20" x="5" y="2" rx="2" />
      <path d="M12 18h.01" />
    </>
  ),
  'fold-closed': (
    <>
      <rect width="10" height="20" x="7" y="2" rx="2" />
      <path d="M9.5 2v20M13.5 5h.01" />
    </>
  ),
  'fold-open': (
    <>
      <rect width="20" height="16" x="2" y="4" rx="2" />
      <path d="M12 4v16M17.5 7h.01" />
    </>
  ),
  tablet: (
    <>
      <rect width="16" height="20" x="4" y="2" rx="2" />
      <path d="M12 18h.01" />
    </>
  ),
  handheld: (
    <>
      <rect width="20" height="12" x="2" y="6" rx="3" />
      <rect width="10" height="6" x="7" y="9" rx="1" />
      <path d="M4.5 12h.01M19.5 12h.01" />
    </>
  ),
  gamepad: (
    <>
      <path d="M6 11h4M8 9v4M15 12h.01M18 10h.01" />
      <path d="M17.32 5H6.68a4 4 0 0 0-3.978 3.59c-.006.052-.01.101-.017.152C2.604 9.416 2 14.456 2 16a3 3 0 0 0 3 3c1 0 1.5-.5 2-1l1.414-1.414A2 2 0 0 1 9.828 16h4.344a2 2 0 0 1 1.414.586L17 18c.5.5 1 1 2 1a3 3 0 0 0 3-3c0-1.545-.604-6.584-.685-7.258-.007-.05-.011-.1-.017-.151A4 4 0 0 0 17.32 5z" />
    </>
  ),
  tv: (
    <>
      <rect width="20" height="15" x="2" y="7" rx="2" />
      <path d="m17 2-5 5-5-5" />
    </>
  ),
  home: (
    <>
      <path d="M15 21v-8a1 1 0 0 0-1-1h-4a1 1 0 0 0-1 1v8" />
      <path d="M3 10a2 2 0 0 1 .709-1.528l7-5.999a2 2 0 0 1 2.582 0l7 5.999A2 2 0 0 1 21 10v9a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z" />
    </>
  ),
  office: (
    <>
      <path d="M6 22V4a2 2 0 0 1 2-2h8a2 2 0 0 1 2 2v18Z" />
      <path d="M6 12H4a2 2 0 0 0-2 2v6a2 2 0 0 0 2 2h2M18 9h2a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2h-2M10 6h4M10 10h4M10 14h4M10 18h4" />
    </>
  ),
  bag: (
    <>
      <path d="M16 20V4a2 2 0 0 0-2-2h-4a2 2 0 0 0-2 2v16" />
      <rect width="20" height="14" x="2" y="6" rx="2" />
    </>
  ),
  rocket: (
    <>
      <path d="M4.5 16.5c-1.5 1.26-2 5-2 5s3.74-.5 5-2c.71-.84.7-2.13-.09-2.91a2.18 2.18 0 0 0-2.91-.09z" />
      <path d="m12 15-3-3a22 22 0 0 1 2-3.95A12.88 12.88 0 0 1 22 2c0 2.72-.78 7.5-6 11a22.35 22.35 0 0 1-4 2z" />
      <path d="M9 12H4s.55-3.03 2-4c1.62-1.08 5 0 5 0M12 15v5s3.03-.55 4-2c1.08-1.62 0-5 0-5" />
    </>
  ),
  bolt: <path d="M13 2 3 14h9l-1 8 10-12h-9l1-8z" />,
  flame: <path d="M8.5 14.5A2.5 2.5 0 0 0 11 12c0-1.38-.5-2-1-3-1.072-2.143-.224-4.054 2-6 .5 2.5 2 4.9 4 6.5 2 1.6 3 3.5 3 5.5a7 7 0 1 1-14 0c0-1.153.433-2.294 1-3a2.5 2.5 0 0 0 2.5 2.5z" />,
  star: <path d="M12 2 15.09 8.26 22 9.27 17 14.14 18.18 21.02 12 17.77 5.82 21.02 7 14.14 2 9.27 8.91 8.26Z" />,
  moon: <path d="M12 3a6 6 0 0 0 9 9 9 9 0 1 1-9-9Z" />,
  planet: (
    <>
      <circle cx="12" cy="12" r="6" />
      <path d="M6.6 9.6C3.6 10.9 1.8 12.4 2.1 13.5c.5 1.6 5.3 1.4 10.7-.4s9.5-4.5 9-6.1c-.3-1-2.4-1.3-5.3-.8" />
    </>
  ),
  gem: (
    <>
      <path d="M6 3h12l4 6-10 13L2 9Z" />
      <path d="M11 3 8 9l4 13 4-13-3-6M2 9h20" />
    </>
  ),
  crown: (
    <>
      <path d="M11.562 3.266a.5.5 0 0 1 .876 0L15.39 8.87a1 1 0 0 0 1.516.294L21.183 5.5a.5.5 0 0 1 .798.519l-2.834 10.246a1 1 0 0 1-.956.734H5.81a1 1 0 0 1-.957-.734L2.02 6.02a.5.5 0 0 1 .798-.519l4.276 3.664a1 1 0 0 0 1.516-.294z" />
      <path d="M5 21h14" />
    </>
  ),
  robot: (
    <>
      <path d="M12 8V4H8" />
      <rect width="16" height="12" x="4" y="8" rx="2" />
      <path d="M2 14h2M20 14h2M15 13v2M9 13v2" />
    </>
  ),
  ghost: (
    <>
      <path d="M9 10h.01M15 10h.01" />
      <path d="M12 2a8 8 0 0 0-8 8v12l3-3 2.5 2.5L12 19l2.5 2.5L17 19l3 3V10a8 8 0 0 0-8-8z" />
    </>
  ),
  cat: (
    <>
      <path d="M12 5c.67 0 1.35.09 2 .26 1.78-2 5.03-2.84 6.42-2.26 1.4.58-.42 7-.42 7 .57 1.07 1 2.24 1 3.44C21 17.9 16.97 21 12 21s-9-3-9-7.56c0-1.25.5-2.4 1-3.44 0 0-1.89-6.42-.5-7 1.39-.58 4.72.23 6.5 2.23A9.04 9.04 0 0 1 12 5Z" />
      <path d="M8 14v.5M16 14v.5M11.25 16.25h1.5L12 17l-.75-.75Z" />
    </>
  ),
  dog: (
    <>
      <path d="M11.25 16.25h1.5L12 17zM16 14v.5M8 14v.5" />
      <path d="M4.42 11.247A13.152 13.152 0 0 0 4 14.556C4 18.728 7.582 21 12 21s8-2.272 8-6.444a11.702 11.702 0 0 0-.493-3.309" />
      <path d="M8.5 8.5c-.384 1.05-1.083 2.028-2.344 2.5-1.931.722-3.576-.297-3.656-1-.113-.994 1.177-6.53 4-7 1.923-.321 3.651.845 3.651 2.235A7.497 7.497 0 0 1 14 5.277c0-1.39 1.844-2.598 3.767-2.277 2.823.47 4.113 6.006 4 7-.08.703-1.725 1.722-3.656 1-1.261-.472-1.855-1.45-2.239-2.5" />
    </>
  ),
  skull: (
    <>
      <path d="m12.5 17-.5-1-.5 1h1z" />
      <path d="M15 22a1 1 0 0 0 1-1v-1a2 2 0 0 0 1.56-3.25 8 8 0 1 0-11.12 0A2 2 0 0 0 8 20v1a1 1 0 0 0 1 1z" />
      <circle cx="15" cy="12" r="1" />
      <circle cx="9" cy="12" r="1" />
    </>
  ),
  heart: <path d="M19 14c1.49-1.46 3-3.21 3-5.5A5.5 5.5 0 0 0 16.5 3c-1.76 0-3 .5-4.5 2-1.5-1.5-2.74-2-4.5-2A5.5 5.5 0 0 0 2 8.5c0 2.3 1.5 4.05 3 5.5l7 7Z" />,
  coffee: (
    <>
      <path d="M10 2v2M14 2v2M6 2v2" />
      <path d="M16 8a1 1 0 0 1 1 1v8a4 4 0 0 1-4 4H7a4 4 0 0 1-4-4V9a1 1 0 0 1 1-1h14a4 4 0 1 1 0 8h-1" />
    </>
  ),
  leaf: (
    <>
      <path d="M11 20A7 7 0 0 1 9.8 6.1C15.5 5 17 4.48 19 2c1 2 2 4.18 2 8 0 5.5-4.78 10-10 10Z" />
      <path d="M2 21c0-3 1.85-5.36 5.08-6C9.5 14.52 12 13 13 12" />
    </>
  ),
  mountain: <path d="m8 3 4 8 5-5 5 15H2L8 3z" />,
} satisfies Record<string, ReactNode>;

export type DeviceIconName = keyof typeof shapes;

export const deviceIconNames: Record<DeviceIconName, string> = {
  tower: 'Tower PC',
  desktop: 'Desktop screen',
  'all-in-one': 'All-in-one',
  laptop: 'Laptop',
  'gaming-laptop': 'Gaming laptop',
  'mini-pc': 'Mini PC',
  workstation: 'Workstation',
  server: 'Server',
  terminal: 'Terminal',
  phone: 'Phone',
  'fold-closed': 'Foldable phone, closed',
  'fold-open': 'Foldable phone, open',
  tablet: 'Tablet',
  handheld: 'Handheld',
  gamepad: 'Gamepad',
  tv: 'TV',
  home: 'Home',
  office: 'Office',
  bag: 'Bag',
  rocket: 'Rocket',
  bolt: 'Bolt',
  flame: 'Flame',
  star: 'Star',
  moon: 'Moon',
  planet: 'Planet',
  gem: 'Gem',
  crown: 'Crown',
  robot: 'Robot',
  ghost: 'Ghost',
  cat: 'Cat',
  dog: 'Dog',
  skull: 'Skull',
  heart: 'Heart',
  coffee: 'Coffee',
  leaf: 'Leaf',
  mountain: 'Mountain',
};

export const deviceIcons = Object.keys(shapes) as DeviceIconName[];

export const deviceIconGroups: ReadonlyArray<{ name: string; icons: readonly DeviceIconName[] }> = [
  { name: 'Devices', icons: ['tower', 'desktop', 'all-in-one', 'laptop', 'gaming-laptop', 'mini-pc', 'workstation', 'server', 'terminal', 'phone', 'fold-closed', 'fold-open', 'tablet', 'handheld', 'gamepad', 'tv'] },
  { name: 'Signs', icons: ['home', 'office', 'bag', 'rocket', 'bolt', 'flame', 'star', 'moon', 'planet', 'gem', 'crown', 'robot', 'ghost', 'cat', 'dog', 'skull', 'heart', 'coffee', 'leaf', 'mountain'] },
];

export const deviceColorNames: Record<(typeof deviceColors)[number], string> = Object.fromEntries(deviceColors.map((color, index) => [color, ['Blue', 'Green', 'Gold', 'Red', 'Violet', 'Teal', 'Pink', 'Olive'][index] ?? color])) as Record<(typeof deviceColors)[number], string>;

export const isDeviceIcon = (name: string | null | undefined): name is DeviceIconName => typeof name === 'string' && Object.hasOwn(shapes, name);

export const fallbackIcon = (kind: string | null | undefined): DeviceIconName => (kind === 'phone' ? 'phone' : 'desktop');

export const colorOf = (color: string | null | undefined, seed: string): string => (typeof color === 'string' && /^#[0-9a-f]{6}$/.test(color) ? color : deviceColor(seed));

export function DeviceGlyph({ icon, className = 'size-3.5' }: { icon: DeviceIconName; className?: string }) {
  return (
    <svg className={className} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      {shapes[icon]}
    </svg>
  );
}

export function DevicesGlyph({ className = 'size-3.5' }: { className?: string }) {
  return (
    <svg className={className} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M18 8V6a2 2 0 0 0-2-2H4a2 2 0 0 0-2 2v7a2 2 0 0 0 2 2h8M10 19v-4M7 19h5" />
      <rect width="6" height="10" x="16" y="12" rx="2" />
    </svg>
  );
}

type DeviceIconProps = { icon: string | null | undefined; color: string | null | undefined; kind?: string | null; seed?: string; size?: number; tile?: boolean; offline?: boolean; label?: string; className?: string };

export function DeviceIcon({ icon, color, kind = null, seed = '', size = 14, tile = false, offline = false, label, className = '' }: DeviceIconProps) {
  const name = isDeviceIcon(icon) ? icon : fallbackIcon(kind);
  const paint = offline ? 'var(--faint)' : colorOf(color, seed);
  const glyph = <DeviceGlyph icon={name} className="size-full" />;
  const common = { 'data-testid': 'device-icon', 'data-icon': name, role: label === undefined ? undefined : 'img', 'aria-label': label, 'aria-hidden': label === undefined ? true : undefined } as const;
  if (!tile)
    return (
      <span {...common} className={`inline-grid flex-none place-items-center ${className}`} style={{ width: size, height: size, color: paint }}>
        {glyph}
      </span>
    );
  const inner = Math.round(size * 0.58);
  return (
    <span {...common} className={`relative inline-grid flex-none place-items-center rounded-[3px] ${className}`} style={{ width: size, height: size, color: paint }}>
      <span className="absolute inset-0 rounded-[inherit] border border-current opacity-35" />
      <span className="absolute inset-0 rounded-[inherit] bg-current opacity-[.13]" />
      <span className="relative" style={{ width: inner, height: inner } as CSSProperties}>
        {glyph}
      </span>
    </span>
  );
}

export function DeviceIconPicker({ icon, color, seed, kind = null, onIcon, onColor }: { icon: string | null | undefined; color: string | null; seed: string; kind?: string | null; onIcon(icon: DeviceIconName): void; onColor(color: string | null): void }) {
  const id = useId();
  const current = isDeviceIcon(icon) ? icon : fallbackIcon(kind);
  const paint = colorOf(color, seed);
  const swatch = (value: string | null, name: string) => (
    <button
      key={value ?? 'auto'}
      type="button"
      role="radio"
      aria-checked={color === value}
      aria-label={name}
      title={name}
      onClick={() => onColor(value)}
      className={`grid size-7 place-items-center rounded-[3px] border ${color === value ? 'border-text' : 'border-line2 hover:border-faint'}`}
    >
      {value === null ? <span className="font-mono text-[9.5px] text-muted">Auto</span> : <span className="size-3.5 rounded-full" style={{ background: value }} />}
    </button>
  );
  return (
    <div data-testid="device-icon-picker" className="flex flex-col gap-3">
      <div role="radiogroup" aria-label="Color" className="flex flex-wrap items-center gap-1.5">
        {swatch(null, `Automatic: ${deviceColorNames[deviceColor(seed) as (typeof deviceColors)[number]] ?? 'a color by the Device ID'}`)}
        {deviceColors.map((value) => swatch(value, deviceColorNames[value]))}
      </div>
      {deviceIconGroups.map((group) => (
        <div key={group.name} className="flex flex-col gap-1.5">
          <span id={`${id}-${group.name}`} className="font-mono text-[10.5px] tracking-[0.06em] text-faint uppercase">
            {group.name}
          </span>
          <div role="radiogroup" aria-labelledby={`${id}-${group.name}`} className="grid grid-cols-[repeat(auto-fill,minmax(34px,1fr))] gap-1">
            {group.icons.map((name) => (
              <button
                key={name}
                type="button"
                role="radio"
                aria-checked={name === current}
                aria-label={deviceIconNames[name]}
                title={deviceIconNames[name]}
                onClick={() => onIcon(name)}
                className={`grid h-[34px] place-items-center rounded-[3px] border ${name === current ? 'edge' : 'border-line hover:border-line2 hover:bg-hover'}`}
                style={name === current ? { color: paint } : undefined}
              >
                <DeviceGlyph icon={name} className={`size-[18px] ${name === current ? '' : 'text-muted'}`} />
              </button>
            ))}
          </div>
        </div>
      ))}
    </div>
  );
}
