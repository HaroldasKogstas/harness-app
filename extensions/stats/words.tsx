import type { PeerAnswer, UiApi } from '@harness/extension-api';
import { slotsOf } from './axis.ts';
import { Bars, Swatch } from './bars.tsx';
import { RangeFields } from './fields.tsx';
import { compact, whole } from './format.ts';
import { wordCounts, wordSources, type shared, type WordChoices, type WordSums } from './shared.ts';

const countNames: Record<WordChoices['count'], string> = { words: 'Words', chars: 'Characters', messages: 'Messages' };
const sourceNames: Record<WordChoices['source'], string> = { you: 'Only you', claude: 'Only Claude', all: 'You and Claude' };
const names = { you: 'You', claude: 'Claude', all: 'Together' } as const;
const colors = { you: 'var(--chart-1)', claude: 'var(--chart-2)' } as const;

type Fill = { filling: boolean; done: number; total: number } | undefined;

export function WordsBlock({ known, api, choices, range, drawn, choose, fill, also, sums, loading, missing }: { known: boolean; api: UiApi<typeof shared>; choices: WordChoices; range: { from: number; to: number }; drawn: { from: number; to: number; per: WordChoices['per'] }; choose(change: Partial<WordChoices>): void; fill: Fill; also: number[]; sums: WordSums | null; loading: boolean; missing: ReadonlyArray<PeerAnswer<WordSums>> }) {
  const phone = api.usePhone();
  const buckets = sums?.buckets ?? [];
  const shown = choices.source === 'all' ? (['you', 'claude'] as const) : ([choices.source] as const);
  const byStart = new Map(buckets.map((bucket) => [bucket.start, bucket]));
  const columns = slotsOf([...byStart.keys(), ...also], drawn, drawn.per).map((start) => {
    const parts = new Map<string, number>(shown.map((who) => [who, byStart.get(start)?.[who][choices.count] ?? 0]));
    return { start, parts, total: [...parts.values()].reduce((sum, value) => sum + value, 0) };
  });
  const totals = { you: buckets.reduce((sum, bucket) => sum + bucket.you[choices.count], 0), claude: buckets.reduce((sum, bucket) => sum + bucket.claude[choices.count], 0) };
  return (
    <section aria-label="Words" className="stats-part">
      <div className="stats-head">
        <h2 className="type-module-title">Words</h2>
        <div className={`${phone ? 'page-tools' : 'stats-fields'} ${known ? '' : 'invisible'}`}>
          <RangeFields api={api} choices={choices} range={range} first={buckets[0]?.start ?? null} choose={choose} />
          <api.Select label="Count" value={choices.count} options={wordCounts.map((count) => ({ value: count, label: countNames[count] }))} onChange={(count) => choose({ count })} />
          <api.Select label="Texts of" value={choices.source} options={wordSources.map((source) => ({ value: source, label: sourceNames[source] }))} onChange={(source) => choose({ source })} />
        </div>
      </div>
      <api.DeviceLines answers={missing} missing="words" />
      {fill?.filling === true ? <api.Wait text={`Counting: ${whole(fill.done)} of ${whole(fill.total)} Sessions`} delay={0} /> : null}
      <dl aria-label={`${countNames[choices.count]} of the range`} className="flex flex-wrap gap-x-8 gap-y-2">
        {(['you', 'claude', 'all'] as const).map((who) => (
          <div key={who} className="flex flex-col">
            <dt className="flex items-center gap-1.5 text-sm text-muted">
              {who !== 'all' && shown.some((one) => one === who) && <Swatch color={colors[who]} />}
              {names[who]}
            </dt>
            <dd className="text-xl tabular-nums">{sums === null ? (loading ? '…' : '–') : whole(who === 'all' ? totals.you + totals.claude : totals[who])}</dd>
          </div>
        ))}
      </dl>
      <Bars
        label={`${countNames[choices.count]} over time`}
        prefix="words-"
        columns={columns}
        series={shown}
        per={drawn.per}
        known={known}
        loading={loading && fill?.filling !== true}
        wait={<api.Wait text="Counting the words…" />}
        wholeSteps
        colorOf={(who) => colors[who as keyof typeof colors]}
        titleOf={(who) => names[who as keyof typeof names]}
        axisText={(value) => compact.format(value)}
        valueText={(value) => `${whole(value)} ${countNames[choices.count].toLowerCase()}`}
        {...(sums === null ? { empty: 'No numbers' } : {})}
      />
    </section>
  );
}
