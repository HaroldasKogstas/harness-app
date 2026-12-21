import type { z } from '@harness/extension-api';
import type { GitServer } from '../../server.ts';
import { defaultFlowConfig, flowFinishSteps, flowInitSteps, flowKindOf, flowRemoveSteps, flowStartSteps, s4Titles, type FlowConfig, type GitPart, type Step } from '../../shared.ts';
import { commitsBetween } from './lean.ts';

export type FlowPart = GitPart<'flowState', 'flow'>;

type Config = z.infer<typeof FlowConfig>;

const keys: Record<keyof Config, string> = {
  main: 'gitflow.branch.master',
  develop: 'gitflow.branch.develop',
  feature: 'gitflow.prefix.feature',
  release: 'gitflow.prefix.release',
  hotfix: 'gitflow.prefix.hotfix',
  versionTag: 'gitflow.prefix.versiontag',
};

export function parseFlowConfig(output: string): { keys: string[]; config: Config | null } {
  const values = new Map<string, string>();
  for (const line of output.split('\n')) {
    const trimmed = line.replace(/\r$/, '');
    if (trimmed === '') continue;
    const space = trimmed.indexOf(' ');
    values.set((space === -1 ? trimmed : trimmed.slice(0, space)).toLowerCase(), space === -1 ? '' : trimmed.slice(space + 1));
  }
  const main = values.get(keys.main);
  const develop = values.get(keys.develop);
  const config =
    main === undefined || develop === undefined || main === '' || develop === ''
      ? null
      : {
          main,
          develop,
          feature: values.get(keys.feature) ?? defaultFlowConfig.feature,
          release: values.get(keys.release) ?? defaultFlowConfig.release,
          hotfix: values.get(keys.hotfix) ?? defaultFlowConfig.hotfix,
          versionTag: values.get(keys.versionTag) ?? defaultFlowConfig.versionTag,
        };
  return { keys: [...values.keys()], config };
}

export function createFlow(git: GitServer): FlowPart {
  const folderOf = (repo: string): string => {
    const folder = git.repos.pathOf(repo);
    if (folder === null) throw new Error('The Repo is not open.');
    return folder;
  };
  const read = async (repo: string, args: string[]): Promise<string | null> => {
    const result = await git.api.core.repos.read({ folder: folderOf(repo), args, kind: 'meta', wait: 'user' });
    return result.ok ? result.stdout : null;
  };
  const readConfig = async (repo: string) => parseFlowConfig((await read(repo, ['config', '--get-regexp', '^gitflow\\.'])) ?? '');
  const branchExists = async (repo: string, name: string): Promise<boolean> => (await read(repo, ['rev-parse', '--verify', '-q', `refs/heads/${name}`])) !== null;
  const currentBranch = async (repo: string): Promise<string | null> => (await read(repo, ['symbolic-ref', '--short', '-q', 'HEAD']))?.trim() || null;

  const run = async (repo: string, title: string, steps: Step[]) => {
    try {
      return await git.queue.runOperation(repo, { kind: 'flow', title, steps, network: false });
    } finally {
      git.api.changed('flowState', repo);
    }
  };

  return {
    data: {
      flowState: async (repo) => {
        if (git.repos.pathOf(repo) === null) return null;
        const { config } = await readConfig(repo);
        return { on: config !== null, config, current: config === null ? null : flowKindOf(config, await currentBranch(repo)) };
      },
    },
    actions: {
      flow: async ({ repo, step, kind, name, config: input, finish, tagMessage }) => {
        if (step === 'init') {
          const config = input ?? defaultFlowConfig;
          if (!(await branchExists(repo, config.main))) throw new Error(`The branch ${config.main} is not there. Make a first commit on it, then initialize Git flow.`);
          return run(repo, `${s4Titles.flow}: initialize`, flowInitSteps(config, await branchExists(repo, config.develop)));
        }
        const { keys: found, config } = await readConfig(repo);
        if (step === 'remove') {
          const steps = flowRemoveSteps(found);
          if (steps.length === 0) throw new Error('Git flow is not on in this repository.');
          return run(repo, `${s4Titles.flow}: remove`, steps);
        }
        if (config === null) throw new Error('Initialize Git flow first.');
        if (kind === null) throw new Error('Pick a feature, a release, or a hotfix.');
        if (step === 'start') {
          const clean = name?.trim() ?? '';
          if (clean === '') throw new Error('Give a name.');
          return run(repo, `${s4Titles.flow}: start ${kind} ${clean}`, flowStartSteps(config, kind, clean));
        }
        const current = flowKindOf(config, await currentBranch(repo));
        const target = name?.trim() || (current?.kind === kind ? current.name : '');
        if (target === '') throw new Error(`Name the ${kind} to finish.`);
        const featureCommits = kind === 'feature' ? await commitsBetween(git, folderOf(repo), config.develop, `${config.feature}${target}`) : null;
        const steps = flowFinishSteps(config, kind, target, finish ?? git.api.settings.get('gitFlow'), tagMessage ?? null, featureCommits);
        if (!(await branchExists(repo, `${config[kind]}${target}`))) throw new Error(`The branch ${config[kind]}${target} is not there.`);
        return run(repo, `${s4Titles.flow}: finish ${kind} ${target}`, steps);
      },
    },
  };
}
