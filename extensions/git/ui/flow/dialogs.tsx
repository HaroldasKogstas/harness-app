import { useEffect, useState, type ReactNode } from 'react';
import type { z } from '@harness/extension-api';
import { commandLine, defaultFlowConfig, flowFinishSteps, flowInitSteps, flowStartSteps, leanSteps, type FlowConfig, type FlowKind } from '../../shared.ts';
import type { GitUi, RegionProps } from '../Page.tsx';
import { GitDialog } from '../dialog/GitDialog.tsx';
import { RefCombo, useMemoryChoice, useSettingChoice } from '../dialog/parts.tsx';

type Kind = z.infer<typeof FlowKind>;
type Config = z.infer<typeof FlowConfig>;
export type LeanStep = 'start' | 'sync' | 'finish';

const kindLabels: Record<Kind, string> = { feature: 'Feature', release: 'Release', hotfix: 'Hotfix' };
const nameLabels: Record<Kind, string> = { feature: 'Name', release: 'Version', hotfix: 'Version' };

function useCommitCount(api: GitUi, repo: string, from: string, to: string | null): number | null {
  const [found, setFound] = useState<{ key: string; count: number | null } | null>(null);
  const key = to === null ? '' : `${from}..${to}`;
  useEffect(() => {
    if (to === null) return;
    let live = true;
    api.call('commitCount', { repo, from, to }).then(
      (count) => live && setFound({ key, count }),
      () => live && setFound({ key, count: null }),
    );
    return () => {
      live = false;
    };
  }, [api, repo, key]);
  return found?.key === key ? found.count : null;
}

function Row({ id, label, children }: { id: string; label: string; children: ReactNode }) {
  return (
    <div className="flex items-center gap-3">
      <label htmlFor={id} className="w-40 flex-none text-muted">
        {label}
      </label>
      {children}
    </div>
  );
}

function TextField({ id, label, value, onChange, placeholder, mono = false, autoFocus = false }: { id: string; label: string; value: string; onChange(value: string): void; placeholder?: string; mono?: boolean; autoFocus?: boolean }) {
  return (
    <div className="flex items-center gap-3">
      <label htmlFor={id} className="w-40 flex-none text-muted">
        {label}
      </label>
      <input id={id} autoFocus={autoFocus} className={`field h-7 min-w-0 flex-1 ${mono ? 'font-mono' : ''}`} value={value} placeholder={placeholder} onChange={(event) => onChange(event.target.value)} />
    </div>
  );
}

function useBranches(api: GitUi, repo: string): string[] | null {
  const refs = api.useData('refs', repo);
  return refs == null ? null : refs.branches.map((branch) => branch.name);
}

export function guessMain(branches: readonly string[]): string {
  return ['main', 'master', 'trunk'].find((name) => branches.includes(name)) ?? branches[0] ?? 'main';
}

export function FlowInitDialog({ region, onClose }: { region: RegionProps; onClose(): void }) {
  const { api, page } = region;
  const repo = page.repo ?? '';
  const branches = useBranches(api, repo);
  const [config, setConfig] = useState<Config | null>(null);
  const shown = config ?? { ...defaultFlowConfig, main: guessMain(branches ?? []) };
  const set = (part: Partial<Config>): void => setConfig({ ...shown, ...part });
  const developExists = branches?.includes(shown.develop) ?? false;
  const off = shown.main.trim() === '' || shown.develop.trim() === '' ? 'Give both branch names.' : shown.main === shown.develop ? 'The two branches must differ.' : branches !== null && !branches.includes(shown.main) ? `The branch ${shown.main} is not there.` : null;
  return (
    <GitDialog api={api} repo={repo} title="Initialize Git flow" command={commandLine(flowInitSteps(shown, developExists))} confirm="Initialize" off={off} onRun={() => api.call('flow', { repo, step: 'init', kind: null, name: null, config: shown })} onClose={onClose}>
      <TextField id="flow-main" label="Production branch" value={shown.main} onChange={(main) => set({ main })} mono />
      <TextField id="flow-develop" label="Development branch" value={shown.develop} onChange={(develop) => set({ develop })} mono />
      <TextField id="flow-feature" label="Feature prefix" value={shown.feature} onChange={(feature) => set({ feature })} mono />
      <TextField id="flow-release" label="Release prefix" value={shown.release} onChange={(release) => set({ release })} mono />
      <TextField id="flow-hotfix" label="Hotfix prefix" value={shown.hotfix} onChange={(hotfix) => set({ hotfix })} mono />
      <TextField id="flow-tag" label="Version tag prefix" value={shown.versionTag} onChange={(versionTag) => set({ versionTag })} mono />
      {!developExists && branches !== null && <p className="text-muted">The page makes {shown.develop} from {shown.main} and checks it out.</p>}
    </GitDialog>
  );
}

export function FlowStartDialog({ region, kind: first, onClose }: { region: RegionProps; kind: Kind; onClose(): void }) {
  const { api, page } = region;
  const repo = page.repo ?? '';
  const config = api.useData('flowState', repo)?.config ?? null;
  const [kind, setKind] = useState<Kind>(first);
  const [name, setName] = useState('');
  const clean = name.trim().replace(/\s+/g, api.useSetting('branchSpaceCharacter'));
  if (config === null) return <GitDialog api={api} repo={repo} title="Start" command="" confirm="Start" off="Git flow is not on." onRun={async () => null} onClose={onClose} />;
  const steps = flowStartSteps(config, kind, clean === '' ? '<name>' : clean);
  return (
    <GitDialog api={api} repo={repo} title={`Start ${kind}`} command={commandLine(steps)} confirm="Start" off={clean === '' ? `Give a ${nameLabels[kind].toLowerCase()}.` : null} sessions onRun={() => api.call('flow', { repo, step: 'start', kind, name: clean })} onClose={onClose}>
      <fieldset className="flex gap-4">
        {(['feature', 'release', 'hotfix'] as const).map((item) => (
          <api.Radio key={item} name="flow-kind" checked={kind === item} onChange={() => setKind(item)}>
            {kindLabels[item]}
          </api.Radio>
        ))}
      </fieldset>
      <TextField id="flow-name" label={nameLabels[kind]} value={name} onChange={setName} autoFocus mono placeholder={kind === 'feature' ? 'my-feature' : '1.0.0'} />
      <p className="text-muted">
        The branch {config[kind]}
        {clean || `<${nameLabels[kind].toLowerCase()}>`} starts from {kind === 'hotfix' ? config.main : config.develop}.
      </p>
    </GitDialog>
  );
}

export function FlowFinishDialog({ region, kind, name: first, onClose }: { region: RegionProps; kind: Kind; name: string | null; onClose(): void }) {
  const { api, page } = region;
  const repo = page.repo ?? '';
  const config = api.useData('flowState', repo)?.config ?? null;
  const branches = useBranches(api, repo);
  const [finish, setFinish] = useSettingChoice(api, 'gitFlow');
  const [picked, setPicked] = useState<string | null>(first);
  const [message, setMessage] = useState('');
  const names = config === null ? [] : (branches ?? []).filter((branch) => branch.startsWith(config[kind]) && branch.length > config[kind].length).map((branch) => branch.slice(config[kind].length));
  const name = picked ?? names[0] ?? null;
  const featureCommits = useCommitCount(api, repo, config?.develop ?? '', kind === 'feature' && config !== null && name !== null ? `${config.feature}${name}` : null);
  if (config === null) return <GitDialog api={api} repo={repo} title="Finish" command="" confirm="Finish" off="Git flow is not on." onRun={async () => null} onClose={onClose} />;
  const tagged = kind !== 'feature';
  const steps = name === null ? [] : flowFinishSteps(config, kind, name, finish, message, featureCommits);
  return (
    <GitDialog
      api={api}
      repo={repo}
      title={`Finish ${kind}`}
      command={commandLine(steps)}
      confirm="Finish"
      off={name === null ? `No ${kind} branch is there.` : null}
      sessions
      onRun={() => api.call('flow', { repo, step: 'finish', kind, name, finish, tagMessage: tagged ? message : null })}
      onClose={onClose}
    >
      {names.length > 0 && (
        <Row id="flow-branch" label="Branch">
          <RefCombo api={api} id="flow-branch" label="Branch" value={name ?? ''} options={names.map((item) => ({ value: item, label: `${config[kind]}${item}` }))} onChange={setPicked} className="min-w-0 flex-1" />
        </Row>
      )}
      {tagged && name !== null && <TextField id="flow-tag-message" label={`Message of the tag ${config.versionTag}${name}`} value={message} onChange={setMessage} placeholder="Empty: a tag with no message" />}
      <div className="flex flex-col gap-1">
        <api.Checkbox checked={finish.deleteBranch} onChange={(deleteBranch) => setFinish({ ...finish, deleteBranch })}>
          Delete the branch
        </api.Checkbox>
        {kind === 'feature' && (
          <api.Checkbox checked={finish.rebaseFeature} onChange={(rebaseFeature) => setFinish({ ...finish, rebaseFeature })}>
            Rebase on {config.develop} first
          </api.Checkbox>
        )}
        {!tagged && (
          <api.Checkbox checked={finish.noFastForward} onChange={(noFastForward) => setFinish({ ...finish, noFastForward })}>
            No fast-forward (always a merge commit)
          </api.Checkbox>
        )}
        {tagged && (
          <api.Checkbox checked={finish.mergeReleaseBack} onChange={(mergeReleaseBack) => setFinish({ ...finish, mergeReleaseBack })}>
            Back merge {config.main} into {config.develop}
          </api.Checkbox>
        )}
      </div>
    </GitDialog>
  );
}

export function LeanDialog({ region, step, onClose }: { region: RegionProps; step: LeanStep; onClose(): void }) {
  const { api, page } = region;
  const repo = page.repo ?? '';
  const branches = useBranches(api, repo);
  const saved = api.useData('repoSettings', repo)?.leanTarget ?? null;
  const head = api.useData('repo', repo)?.head.branch ?? null;
  const [target, setTarget] = useState<string | null>(null);
  const [name, setName] = useState<string | null>(null);
  const [noFf, setNoFf] = useMemoryChoice(api, 'leanNoFf', false);
  const [deleteBranch, setDeleteBranch] = useMemoryChoice(api, 'leanDelete', true);
  const space = api.useSetting('branchSpaceCharacter');
  const main = target ?? saved ?? guessMain(branches ?? []);
  const others = (branches ?? []).filter((branch) => branch !== main);
  const branch = step === 'start' ? (name ?? '').trim().replace(/\s+/g, space) : (name ?? (head !== main ? head : null) ?? others[0] ?? '');
  const branchCommits = useCommitCount(api, repo, main, step === 'finish' && branch !== '' ? branch : null);
  const steps = leanSteps(step, branch === '' ? '<name>' : branch, main, noFf, deleteBranch, branchCommits);
  const titles: Record<LeanStep, string> = { start: 'Start a branch', sync: `Sync with ${main}`, finish: `Finish into ${main}` };
  const run = async () => {
    if (main !== saved) await api.call('setRepoSettings', { repo, leanTarget: main });
    return api.call('lean', { repo, step, name: branch, target: main, noFf, deleteBranch });
  };
  return (
    <GitDialog api={api} repo={repo} title={`Lean branching: ${titles[step]}`} command={commandLine(steps)} confirm={step === 'start' ? 'Start' : step === 'sync' ? 'Sync' : 'Finish'} off={branch === '' ? (step === 'start' ? 'Give a name.' : 'Pick a branch.') : null} sessions onRun={run} onClose={onClose}>
      {branches !== null && (
        <Row id="lean-main" label="Main branch">
          <RefCombo api={api} id="lean-main" label="Main branch" value={main} options={[...new Set([main, ...branches])].map((item) => ({ value: item, label: item }))} onChange={setTarget} className="min-w-0 flex-1" />
        </Row>
      )}
      {step === 'start' ? (
        <TextField id="lean-name" label="Name" value={name ?? ''} onChange={setName} autoFocus mono />
      ) : (
        others.length > 0 && (
          <Row id="lean-branch" label="Branch">
            <RefCombo api={api} id="lean-branch" label="Branch" value={branch} options={others.map((item) => ({ value: item, label: item }))} onChange={setName} className="min-w-0 flex-1" />
          </Row>
        )
      )}
      {step === 'sync' && <p className="text-muted">The page rebases {branch || 'the branch'} on {main}. It stashes your changes first and applies them again after.</p>}
      {step === 'finish' && (
        <div className="flex flex-col gap-1">
          <api.Checkbox checked={noFf} onChange={setNoFf}>
            No fast-forward (always a merge commit)
          </api.Checkbox>
          <api.Checkbox checked={deleteBranch} onChange={setDeleteBranch}>
            Delete the branch
          </api.Checkbox>
        </div>
      )}
    </GitDialog>
  );
}
