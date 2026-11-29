import { formatFullStamp, formatStamp } from './format.ts';
import { useToday } from './today.ts';

export function Stamp({ iso, testId }: { iso: string; testId: string }) {
  const today = useToday();
  return (
    <time data-testid={testId} dateTime={iso} title={formatFullStamp(iso)}>
      {formatStamp(iso, new Date(today))}
    </time>
  );
}
