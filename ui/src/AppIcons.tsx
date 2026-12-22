import { useEffect, useRef, useSyncExternalStore } from 'react';
import { appIconNames, appIcons, gitLogoAt, type AppIcon } from '@harness/protocol/app-icons';
import { colorsVersion, onColors } from '@harness/protocol/color-scheme';
import { iconPixels } from '@harness/protocol/taskbar-icon';

const gitLogoMask = (() => {
  const { half, corner, line, dot, a, b, c, start } = gitLogoAt(2);
  const side = half * Math.SQRT2;
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 2 2"><mask id="m"><rect x="${half - side / 2}" y="${half - side / 2}" width="${side}" height="${side}" rx="${corner}" transform="rotate(45 ${half} ${half})" fill="white"/><path d="M${start.join(' ')}L${c.join(' ')}M${a.join(' ')}V${b[1]}" stroke="black" stroke-width="${line}"/>${[a, b, c].map(([x, y]) => `<circle cx="${x}" cy="${y}" r="${dot}"/>`).join('')}</mask><rect width="2" height="2" mask="url(#m)"/></svg>`;
  return `url("data:image/svg+xml,${encodeURIComponent(svg)}")`;
})();

export function LogoMark({ icon }: { icon: AppIcon }) {
  if (icon === 'harness') return 'H';
  return <span data-testid="logo-mark" data-icon={icon} role="img" aria-label={appIconNames[icon]} className="logo-diamond" style={{ maskImage: gitLogoMask }} />;
}

export function AppIconImage({ icon, size = 20 }: { icon: AppIcon; size?: number }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const colors = useSyncExternalStore(onColors, colorsVersion);
  useEffect(() => {
    const element = canvas.current;
    const context = element?.getContext('2d');
    if (element == null || context == null) return;
    const pixels = Math.max(16, Math.round(size * window.devicePixelRatio));
    element.width = pixels;
    element.height = pixels;
    const bgra = iconPixels(pixels, icon);
    const rgba = new Uint8ClampedArray(bgra.length);
    for (let at = 0; at < bgra.length; at += 4) {
      rgba[at] = bgra[at + 2]!;
      rgba[at + 1] = bgra[at + 1]!;
      rgba[at + 2] = bgra[at]!;
      rgba[at + 3] = bgra[at + 3]!;
    }
    context.putImageData(new ImageData(rgba, pixels, pixels), 0, 0);
  }, [icon, size, colors]);
  return <canvas ref={canvas} data-testid="app-icon" data-icon={icon} aria-hidden="true" className="flex-none rounded-[2px]" style={{ width: size, height: size }} />;
}

export function AppIconPicker({ value, onChange, disabled = false, compact = false }: { value: AppIcon; onChange(icon: AppIcon): void; disabled?: boolean; compact?: boolean }) {
  return (
    <div role="radiogroup" aria-label="Icon" className="flex flex-wrap items-center gap-1.5">
      {appIcons.map((icon) => (
        <button
          key={icon}
          type="button"
          role="radio"
          aria-checked={icon === value}
          disabled={disabled}
          title={`The ${appIconNames[icon]} icon`}
          onClick={() => onChange(icon)}
          aria-label={appIconNames[icon]}
          className={`btn ${icon === value ? 'edge' : 'btn-plain border-line'} gap-1.5 ${compact ? 'px-1.5' : 'px-2'}`}
        >
          <AppIconImage icon={icon} size={18} />
          {!compact && appIconNames[icon]}
        </button>
      ))}
    </div>
  );
}
