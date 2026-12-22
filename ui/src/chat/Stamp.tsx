import { fullTime, stamp } from '@harness/protocol/when';
import { useToday } from './today.ts';

export function Stamp({ iso, testId }: { iso: string; testId: string }) {
  const today = useToday();
  return (
    <time data-testid={testId} dateTime={iso} title={fullTime(iso)}>
      {stamp(iso, new Date(today))}
    </time>
  );
}
