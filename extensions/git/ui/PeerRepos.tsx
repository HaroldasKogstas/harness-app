import { okAnswers } from '@harness/extension-api';
import { BranchIcon } from './OpenPage.tsx';
import type { GitUi } from './Page.tsx';

type PeerRepo = { path: string; name: string; branch: string | null; label: string };

const labels = { project: 'Project', worktree: 'worktree' } as const;

export function PeerRepos({ api, words }: { api: GitUi; words: readonly string[] }) {
  const peers = api.usePeerDevices();
  const tabs = api.usePeerData('tabs', peers);
  const offers = api.usePeerData('offers', peers);
  if (peers.length === 0) return null;
  const open = new Map(okAnswers(tabs).map(({ device, value }) => [device, value.tabs]));
  return (
    <>
      <api.DeviceLines answers={offers} missing="repositories" className="mt-3 px-3" />
      {okAnswers(offers).map(({ device, name, value }) => {
        const found = new Map<string, PeerRepo>();
        for (const tab of open.get(device) ?? []) if (!tab.missing) found.set(tab.path.toLowerCase(), { path: tab.path, name: tab.name, branch: tab.branch, label: 'open there' });
        for (const { path, name: title, branch, source } of value.rows) if (source !== 'fork-app' && (source === 'project' || words.length > 0) && !found.has(path.toLowerCase())) found.set(path.toLowerCase(), { path, name: title, branch, label: labels[source] });
        const rows = [...found.values()].filter((repo) => words.every((word) => `${repo.name} ${repo.path} ${repo.branch ?? ''} ${name}`.toLowerCase().includes(word)));
        if (rows.length === 0) return null;
        return (
          <section key={device} aria-label={`Repositories on ${name}`} className="mt-4">
            <h3 className="type-module-title flex items-center gap-2 px-3 pb-1">
              <api.DeviceIcon device={device} />
              {`On ${name}`}
            </h3>
            {rows.map((repo) => (
              <button
                key={repo.path}
                type="button"
                title={`${repo.path}\nOpens the Git page of ${name}`}
                onClick={() => api.openRemotePage(device, 'git', repo.path)}
                className="flex h-9 w-full cursor-pointer items-center gap-3 rounded-[3px] px-3 text-left text-muted hover:bg-hover hover:text-text"
              >
                <span className="max-w-[40%] flex-none truncate font-mono text-[12.5px] text-text">{repo.name}</span>
                {repo.branch !== null && (
                  <span className="flex max-w-[30%] flex-none items-center gap-1 truncate font-mono text-[11.5px]">
                    <BranchIcon />
                    <span className="truncate">{repo.branch}</span>
                  </span>
                )}
                <span className="min-w-0 flex-1 truncate text-[11.5px] text-faint">{repo.path}</span>
                <span className="chip h-5 flex-none px-1.5 text-[10.5px]">{repo.label}</span>
              </button>
            ))}
          </section>
        );
      })}
    </>
  );
}
