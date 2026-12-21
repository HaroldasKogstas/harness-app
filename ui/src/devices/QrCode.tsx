import { useMemo } from 'react';
import qrcode from 'qrcode-generator';

const quiet = 4;

export function qrPath(text: string): { count: number; path: string } {
  const code = qrcode(0, 'M');
  code.addData(text, 'Byte');
  code.make();
  const count = code.getModuleCount();
  let path = '';
  for (let row = 0; row < count; row += 1) for (let column = 0; column < count; column += 1) if (code.isDark(row, column)) path += `M${column} ${row}h1v1h-1z`;
  return { count, path };
}

export function QrCode({ text, size = 200, label = 'QR code' }: { text: string; size?: number; label?: string }) {
  const { count, path } = useMemo(() => qrPath(text), [text]);
  const side = count + quiet * 2;
  return (
    <svg data-testid="qr-code" role="img" aria-label={label} width={size} height={size} viewBox={`${-quiet} ${-quiet} ${side} ${side}`} className="flex-none rounded-[3px]" style={{ background: 'var(--text)', color: 'var(--bg)' }}>
      <path d={path} fill="currentColor" shapeRendering="crispEdges" />
    </svg>
  );
}
