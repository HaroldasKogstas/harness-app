import { useEffect, useState } from 'react';
import type { GitUi } from '../Page.tsx';
import { waitTexts } from '../dialog/texts.ts';

type Answer = { off: string | null; rows: Array<{ name: string; url: string; description: string | null }> };

export function GitHubRepoList({ api, picked, onPick }: { api: GitUi; picked: string; onPick(url: string, name: string): void }) {
  const [answer, setAnswer] = useState<Answer | null>(null);
  const [filter, setFilter] = useState('');
  useEffect(() => {
    let live = true;
    api.call('githubRepos', {}).then(
      (result) => live && setAnswer(result),
      (error: unknown) => live && setAnswer({ off: `GitHub: ${error instanceof Error ? error.message : String(error)}`, rows: [] }),
    );
    return () => {
      live = false;
    };
  }, [api]);
  if (answer === null) return <api.Wait text={waitTexts.github} />;
  if (answer.off !== null)
    return (
      <p data-testid="github-off" className="text-faint">
        {answer.off}
      </p>
    );
  const words = filter.toLowerCase().split(/\s+/).filter(Boolean);
  const rows = answer.rows.filter((row) => words.every((word) => `${row.name} ${row.description ?? ''}`.toLowerCase().includes(word)));
  return (
    <div className="flex flex-col gap-1">
      <span className="text-muted">Your GitHub repositories</span>
      <input aria-label="Filter your GitHub repositories" className="field h-7" placeholder="Filter" value={filter} onChange={(event) => setFilter(event.target.value)} />
      <ul role="listbox" aria-label="Your GitHub repositories" className="h-40 overflow-y-auto rounded-[3px] border border-line">
        {rows.map((row) => (
          <li
            key={row.url}
            role="option"
            aria-selected={row.url === picked}
            title={row.description ?? row.url}
            onClick={() => onPick(row.url, row.name.split('/').pop() ?? row.name)}
            className={`flex cursor-default items-baseline gap-2 truncate px-2 py-0.5 ${row.url === picked ? 'bg-active text-text' : 'text-muted hover:bg-hover'}`}
          >
            <span className="flex-none font-mono text-[12px]">{row.name}</span>
            {row.description !== null && <span className="min-w-0 truncate text-[11.5px] text-faint">{row.description}</span>}
          </li>
        ))}
        {rows.length === 0 && <li className="px-2 py-0.5 text-faint">No repository fits the filter.</li>}
      </ul>
    </div>
  );
}
