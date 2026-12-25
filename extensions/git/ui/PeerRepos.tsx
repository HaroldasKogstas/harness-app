import { okAnswers } from '@harness/extension-api';
import { BranchIcon } from './OpenPage.tsx';
import type { GitUi } from './Page.tsx';

type PeerRepo = { path: string; name: string; branch: string | null; label: string | null };

const labels = { project: null, worktree: 'Worktree' } as const;

const nobody: ReturnType<GitUi['usePeerDevices']> = [];

export function usePeerRepos(api: GitUi, words: readonly string[], waits = false) {
  const paired = api.usePeerDevices();
  const peers = waits ? nobody : paired;
  const tabs = api.usePeerData('tabs', peers);
  const answers = api.usePeerData('offers', peers);
  const own = api.usePcs().find((pc) => pc.here)?.deviceId;
  const open = new Map(okAnswers(tabs).map(({ device, value }) => [device, value.tabs]));
  const devices = okAnswers(answers).map(({ device, name, value }) => {
    const found = new Map<string, PeerRepo>();
    for (const tab of open.get(device) ?? []) if (!tab.missing) found.set(tab.path.toLowerCase(), { path: tab.path, name: tab.name, branch: tab.branch, label: 'Open there' });
    for (const { path, name: title, branch, source } of value.rows) if (source !== 'fork-app' && (source === 'project' || words.length > 0) && !found.has(path.toLowerCase())) found.set(path.toLowerCase(), { path, name: title, branch, label: labels[source] });
    return { device, name, rows: [...found.values()].filter((repo) => words.every((word) => `${repo.name} ${repo.path} ${repo.branch ?? ''} ${name}`.toLowerCase().includes(word))) };
  });
  return { peers, answers, devices, here: devices.length > 0 ? own : undefined };
}

export function PeerRepos({ api, found: { peers, answers, devices }, current, onPoint }: { api: GitUi; found: ReturnType<typeof usePeerRepos>; current: number; onPoint(index: number): void }) {
  if (peers.length === 0) return null;
  let next = 0;
  return (
    <>
      <api.DeviceLines answers={answers} missing="repositories" className="mt-3 px-3" />
      {devices.map(({ device, name, rows }) => {
        if (rows.length === 0) return null;
        return (
          <section key={device} aria-label={`Repositories on ${name}`} className="mt-4">
            <h3 className="type-module-title flex items-center gap-2 px-3 pb-1">
              <api.DeviceIcon device={device} />
              {`On ${name}`}
            </h3>
            {rows.map((repo) => {
              const index = next++;
              return (
                <div
                  key={repo.path}
                  role="option"
                  aria-selected={index === current}
                  title={`${repo.path}\nOpens the Git page of ${name}`}
                  onPointerMove={() => onPoint(index)}
                  onClick={(event) => api.openRemotePage(device, 'git', repo.path, { newTab: event.ctrlKey })}
                  className={`flex h-9 cursor-pointer items-center gap-3 rounded-[3px] px-3 ${index === current ? 'bg-tint text-text' : 'text-muted'}`}
                >
                  <api.DeviceIcon device={device} className="-mr-1" />
                  <span className="flex min-w-0 flex-1 items-baseline gap-3">
                    <span className="max-w-[40%] flex-none truncate text-base text-text">{repo.name}</span>
                    {repo.branch !== null && (
                      <span className="flex max-w-[30%] flex-none items-baseline gap-1 truncate font-mono text-sm">
                        <BranchIcon />
                        <span className="truncate">{repo.branch}</span>
                      </span>
                    )}
                    <span className="min-w-0 flex-1 truncate text-sm text-faint">{repo.path}</span>
                  </span>
                  {repo.label !== null && <span className="chip h-5 flex-none px-1.5 text-xs">{repo.label}</span>}
                </div>
              );
            })}
          </section>
        );
      })}
    </>
  );
}
