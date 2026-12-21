import type { z } from '@harness/extension-api';
import type { FlowConfig, FlowFinish, FlowKind } from './schemas/s4.ts';

export type Step = { args: string[]; program?: string };

type Config = z.infer<typeof FlowConfig>;
type Finish = z.infer<typeof FlowFinish>;
type Kind = z.infer<typeof FlowKind>;

export const valueNames = ['repo', 'repo:name', 'sha', 'ref', 'ref:short', 'file', 'file:name', 'submodule'] as const;

export const valueHelp: Record<(typeof valueNames)[number], string> = {
  repo: 'The path of the Repo',
  'repo:name': 'The name of the Repo folder',
  sha: 'The ID of the selected commit',
  ref: 'The full name of the selected branch or tag (refs/heads/main)',
  'ref:short': 'The short name of the selected branch or tag (main)',
  file: 'The path of the selected file in the Repo',
  'file:name': 'The name of the selected file',
  submodule: 'The path of the selected submodule',
};

const placeholder = /\$\{([^}\s]+)\}/g;
const lonePlaceholder = /^\$\{[^}\s]+\}$/;

export function expandValues(text: string, values: Readonly<Record<string, string>>, encode: (value: string) => string = (value) => value): { text: string; unknown: string[] } {
  const unknown: string[] = [];
  const out = text.replace(placeholder, (whole, name: string) => {
    const value = values[name];
    if (value === undefined) {
      if (!unknown.includes(name)) unknown.push(name);
      return whole;
    }
    return encode(value);
  });
  return { text: out, unknown };
}

export function splitArgs(text: string): Array<{ text: string; quoted: boolean }> {
  const out: Array<{ text: string; quoted: boolean }> = [];
  let current = '';
  let quoted = false;
  let inQuotes = false;
  let started = false;
  for (let index = 0; index < text.length; index++) {
    const char = text[index] ?? '';
    if (inQuotes) {
      if (char === '"' && text[index + 1] === '"') {
        current += '"';
        index++;
      } else if (char === '"') inQuotes = false;
      else current += char;
      continue;
    }
    if (char === '"') {
      inQuotes = true;
      quoted = true;
      started = true;
    } else if (/\s/.test(char)) {
      if (started) out.push({ text: current, quoted });
      current = '';
      quoted = false;
      started = false;
    } else {
      current += char;
      started = true;
    }
  }
  if (started) out.push({ text: current, quoted });
  return out;
}

export function argsOf(template: string, values: Readonly<Record<string, string>>): { args: string[]; unknown: string[] } {
  const unknown: string[] = [];
  const args: string[] = [];
  for (const token of splitArgs(template)) {
    const expanded = expandValues(token.text, values);
    for (const name of expanded.unknown) if (!unknown.includes(name)) unknown.push(name);
    if (expanded.text === '' && !token.quoted && lonePlaceholder.test(token.text)) continue;
    args.push(expanded.text);
  }
  return { args, unknown };
}

const bashName = /^[A-Za-z_][A-Za-z0-9_]*$/;

export function bashArgs(script: string, values: Readonly<Record<string, string>>): string[] {
  const names = Object.keys(values).filter((name) => bashName.test(name.replace(':', '_')));
  const prefix = names.length === 0 ? '' : `${names.map((name, index) => `${name.replace(':', '_')}="\${${index + 1}}"`).join('; ')}; shift ${names.length}\n`;
  const body = script.replace(/\$\{(repo|ref|file):(name|short)\}/g, '${$1_$2}');
  return ['-c', `${prefix}${body}`, 'bash', ...names.map((name) => values[name] ?? '')];
}

export const urlValue = (value: string): string => encodeURIComponent(value).replaceAll('%2F', '/');

const quote = (arg: string): string => (arg === '' ? '""' : /[\s"]/.test(arg) ? `"${arg.replaceAll('"', '""')}"` : arg);

export function commandLine(steps: readonly Step[]): string {
  return steps.map((step) => [step.program ?? 'git', ...step.args].map(quote).join(' ')).join(' && ');
}

const git = (...args: string[]): Step => ({ args });

export const defaultFlowConfig: Config = { main: 'master', develop: 'develop', feature: 'feature/', release: 'release/', hotfix: 'hotfix/', versionTag: '' };

export function flowBranch(config: Config, kind: Kind, name: string): string {
  return `${config[kind]}${name}`;
}

export function flowKindOf(config: Config, branch: string | null): { kind: Kind; name: string } | null {
  if (branch === null) return null;
  for (const kind of ['feature', 'release', 'hotfix'] as const) {
    const prefix = config[kind];
    if (prefix !== '' && branch.startsWith(prefix) && branch.length > prefix.length) return { kind, name: branch.slice(prefix.length) };
  }
  return null;
}

export function flowInitSteps(config: Config, developExists: boolean): Step[] {
  return [
    git('config', '--end-of-options', 'gitflow.branch.master', config.main),
    git('config', '--end-of-options', 'gitflow.branch.develop', config.develop),
    git('config', '--end-of-options', 'gitflow.prefix.feature', config.feature),
    git('config', '--end-of-options', 'gitflow.prefix.bugfix', 'bugfix/'),
    git('config', '--end-of-options', 'gitflow.prefix.release', config.release),
    git('config', '--end-of-options', 'gitflow.prefix.hotfix', config.hotfix),
    git('config', '--end-of-options', 'gitflow.prefix.support', 'support/'),
    git('config', '--end-of-options', 'gitflow.prefix.versiontag', config.versionTag),
    ...(developExists ? [] : [git('branch', '--end-of-options', config.develop, config.main), git('checkout', '--end-of-options', config.develop)]),
  ];
}

export function flowStartSteps(config: Config, kind: Kind, name: string): Step[] {
  return [git('checkout', '-b', flowBranch(config, kind, name), '--end-of-options', kind === 'hotfix' ? config.main : config.develop)];
}

export function flowFinishSteps(config: Config, kind: Kind, name: string, finish: Finish, tagMessage: string | null, featureCommits: number | null = null): Step[] {
  const branch = flowBranch(config, kind, name);
  const merge = (from: string, noFf: boolean): Step => git('merge', ...(noFf ? ['--no-ff'] : []), '--no-edit', '--end-of-options', from);
  const remove = finish.deleteBranch ? [git('branch', '-D', '--end-of-options', branch)] : [];
  if (kind === 'feature') return [...(finish.rebaseFeature ? [git('rebase', '--end-of-options', config.develop, branch)] : []), git('checkout', '--end-of-options', config.develop), merge(branch, finish.noFastForward || featureCommits !== 1), ...remove];
  const tag = `${config.versionTag}${name}`;
  const message = tagMessage?.trim() ?? '';
  return [
    git('checkout', '--end-of-options', config.main),
    merge(branch, true),
    message === '' ? git('tag', '--end-of-options', tag) : git('tag', '-a', '-m', message, '--end-of-options', tag),
    git('checkout', '--end-of-options', config.develop),
    merge(finish.mergeReleaseBack ? tag : branch, true),
    ...remove,
  ];
}

export function flowRemoveSteps(keys: readonly string[]): Step[] {
  const sections = [...new Set(keys.filter((key) => key.toLowerCase().startsWith('gitflow.')).map((key) => key.slice(0, key.lastIndexOf('.'))))];
  return sections.map((section) => git('config', '--remove-section', section));
}

export function leanSteps(step: 'start' | 'sync' | 'finish', name: string, target: string, noFf: boolean, deleteBranch: boolean, branchCommits: number | null = null): Step[] {
  if (step === 'start') return [git('checkout', '-b', name, '--end-of-options', target)];
  if (step === 'sync') return [git('rebase', '--autostash', '--end-of-options', target, name)];
  return [git('checkout', '--end-of-options', target), git('merge', ...(noFf || branchCommits !== 1 ? ['--no-ff'] : []), '--no-edit', '--end-of-options', name), ...(deleteBranch ? [git('branch', '-D', '--end-of-options', name)] : [])];
}
