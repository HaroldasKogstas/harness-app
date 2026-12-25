import type { UiApi } from '@harness/extension-api';
import { customOf, dateValue, perNames, rangeNames, timeOfDate } from './range.ts';
import { pers, ranges, type Choices, type shared } from './shared.ts';

type RangeChoices = Pick<Choices, 'range' | 'from' | 'to' | 'per'>;

export function RangeFields({ api, choices, range, first, choose }: { api: UiApi<typeof shared>; choices: RangeChoices; range: { from: number; to: number }; first: number | null; choose(change: Partial<RangeChoices>): void }) {
  return (
    <>
      <api.Select label="Range" value={choices.range} options={ranges.map((name) => ({ value: name, label: rangeNames[name] }))} onChange={(next) => choose(next === 'custom' ? customOf(range, first) : { range: next })} />
      {choices.range === 'custom' ? (
        <>
          <api.DateField label="From" value={dateValue(choices.from)} onChange={(day) => choose({ from: timeOfDate(day) })} />
          <api.DateField label="To" value={dateValue(choices.to)} onChange={(day) => choose({ to: timeOfDate(day) })} />
        </>
      ) : null}
      <api.Select label="Per" value={choices.per} options={pers.map((per) => ({ value: per, label: perNames[per] }))} onChange={(per) => choose({ per })} />
    </>
  );
}
