import type { UiApi } from '@harness/extension-api';
import type { Stats } from './shared.ts';

const whole = (count: number): string => count.toLocaleString('en-US');

export function WordsBlock({ words, loading = true, range, fill, Wait }: { words: Stats['words'] | null; loading?: boolean; range: string; fill: { filling: boolean; done: number; total: number } | undefined; Wait: UiApi['Wait'] }) {
  const rows: Array<[string, { words: number; chars: number } | null]> = [
    ['You', words?.you ?? null],
    ['Claude', words?.claude ?? null],
    ['Total', words === null ? null : { words: words.you.words + words.claude.words, chars: words.you.chars + words.claude.chars }],
  ];
  return (
    <section aria-label="Words" className="pane flex flex-col gap-3 p-4">
      <h2 className="type-module-title">Words</h2>
      <p className="text-muted">{range}, the range of Usage and Cost</p>
      {fill?.filling === true ? <Wait text={`Counting: ${whole(fill.done)} of ${whole(fill.total)} Sessions`} delay={0} /> : words === null && loading ? <Wait text="Counting the words…" /> : null}
      <table className="w-full max-w-xl text-left">
        <thead className="text-muted">
          <tr>
            <th scope="col" />
            <th scope="col" className="text-right">
              Words
            </th>
            <th scope="col" className="text-right">
              Characters
            </th>
          </tr>
        </thead>
        <tbody>
          {rows.map(([name, count]) => (
            <tr key={name} className={name === 'Total' ? 'border-t border-line2' : undefined}>
              <th scope="row" className="font-normal">
                {name}
              </th>
              <td className="text-right tabular-nums">{count === null ? '…' : whole(count.words)}</td>
              <td className="text-right tabular-nums">{count === null ? '…' : whole(count.chars)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </section>
  );
}
