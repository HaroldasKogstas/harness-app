const gib = 1024 ** 3;

const rateUnits = ['B/s', 'kB/s', 'MB/s', 'GB/s'];

export function formatRate(bytes: number | undefined): string {
  if (bytes === undefined || !Number.isFinite(bytes)) return '—';
  let value = Math.max(0, bytes);
  let unit = 0;
  while (value >= 999.5 && unit < rateUnits.length - 1) {
    value /= 1000;
    unit++;
  }
  const number = unit === 0 || value >= 9.95 ? String(Math.round(value)) : value.toFixed(1);
  return `${number} ${rateUnits[unit] ?? ''}`;
}

export function formatRates(first: string, one: number | undefined, second: string, two: number | undefined): string {
  return `${`${first} ${formatRate(one)}`.padStart(10, ' ')}  ${`${second} ${formatRate(two)}`.padStart(10, ' ')}`;
}

export function shortRates(first: string, one: number | undefined, second: string, two: number | undefined): string {
  return `${`${first}${shortRate(one)}`.padStart(5, ' ')} ${`${second}${shortRate(two)}`.padStart(5, ' ')}`;
}

const shortUnits = ['B', 'k', 'M', 'G'];

export function shortRate(bytes: number | undefined): string {
  if (bytes === undefined || !Number.isFinite(bytes)) return '—';
  let value = Math.max(0, bytes);
  let unit = 0;
  while (value >= 999.5 && unit < shortUnits.length - 1) {
    value /= 1000;
    unit++;
  }
  const number = unit === 0 || value >= 9.95 ? String(Math.round(value)) : value.toFixed(1);
  return `${number}${shortUnits[unit] ?? ''}`;
}

export function formatBytes(bytes: number | undefined, digits = 1): string {
  if (bytes === undefined || !Number.isFinite(bytes)) return '—';
  const units = ['B', 'KB', 'MB', 'GB', 'TB'];
  let value = Math.max(0, bytes);
  let unit = 0;
  while (value >= 1023.5 && unit < units.length - 1) {
    value /= 1024;
    unit++;
  }
  return `${unit === 0 ? Math.round(value) : value.toFixed(digits)} ${units[unit]}`;
}

export function formatGiB(bytes: number | undefined): string {
  return bytes === undefined || !Number.isFinite(bytes) ? '—' : (bytes / gib).toFixed(1);
}

export function formatPercent(value: number | undefined, width = 4): string {
  return (value === undefined || !Number.isFinite(value) ? '—' : `${Math.round(value)}%`).padStart(width, ' ');
}

export function formatDuration(seconds: number | undefined): string {
  if (seconds === undefined || !Number.isFinite(seconds)) return '—';
  const days = Math.floor(seconds / 86_400);
  const hours = Math.floor((seconds % 86_400) / 3600);
  const minutes = Math.floor((seconds % 3600) / 60);
  return `${days > 0 ? `${days}d ` : ''}${String(hours).padStart(days > 0 ? 2 : 1, '0')}:${String(minutes).padStart(2, '0')}:${String(Math.floor(seconds % 60)).padStart(2, '0')}`;
}

export function formatCount(value: number | undefined): string {
  return value === undefined || !Number.isFinite(value) ? '—' : Math.round(value).toLocaleString('en-US');
}

export function formatSpeed(bitsPerSecond: number | undefined): string {
  if (bitsPerSecond === undefined || !Number.isFinite(bitsPerSecond)) return '—';
  if (bitsPerSecond >= 1e9) return `${+(bitsPerSecond / 1e9).toFixed(1)} Gbps`;
  if (bitsPerSecond >= 1e6) return `${+(bitsPerSecond / 1e6).toFixed(1)} Mbps`;
  return `${Math.round(bitsPerSecond / 1e3)} Kbps`;
}

export function spaceTone(free: number | undefined, total: number | undefined): '--red' | '--chart-4' | null {
  if (free === undefined || total === undefined || total <= 0) return null;
  if (free < Math.min(total * 0.05, 20 * gib)) return '--red';
  return free < Math.min(total * 0.1, 100 * gib) ? '--chart-4' : null;
}

export function niceTop(value: number, least: number): number {
  const top = Math.max(least, value);
  const power = 10 ** Math.floor(Math.log10(top));
  const step = [1, 2, 2.5, 5, 10].find((each) => each * power >= top) ?? 10;
  return step * power;
}
