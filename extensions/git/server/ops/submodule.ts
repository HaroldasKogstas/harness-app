import fs from 'node:fs';
import path from 'node:path';
import type { z } from '@harness/extension-api';
import type { GitServer } from '../../server.ts';
import { checked, RemoteUrl, repoPathProblem, s4Titles, type GitPart, type SubmoduleStep } from '../../shared.ts';
import { behindLinks, linksOut, withoutLinks } from './links.ts';
import { listed, lossesOf } from './losses.ts';
import { textOf, type Reader } from './merge.ts';
import { parseStatusFiles } from './worktree.ts';

export type SubmodulePart = GitPart<never, 'submoduleRun' | 'submoduleCommits' | 'submodulePlan'>;

type Step = z.infer<typeof SubmoduleStep>;

export const submoduleUpdateArgs = ['submodule', 'update', '--init', '--recursive'];

export function submoduleSteps(input: { step: Step; path: string; url?: string | undefined; to?: string | undefined; all?: boolean | undefined }): { steps: Array<{ args: string[] }>; network: boolean } {
  const need = (value: string | undefined, what: string): string => {
    if (value === undefined || value.trim() === '') throw new Error(`Give ${what}.`);
    return value.trim();
  };
  const at = input.all === true ? [] : ['--', need(input.path, 'the path of the submodule')];
  switch (input.step) {
    case 'add':
      return { steps: [{ args: ['submodule', 'add', '--', checked(RemoteUrl, need(input.url, 'a URL')), need(input.path, 'a path')] }], network: true };
    case 'update':
      return { steps: [{ args: [...submoduleUpdateArgs, ...at] }], network: true };
    case 'sync':
      return { steps: [{ args: ['submodule', 'sync', '--recursive', ...at] }], network: false };
    case 'move':
      return { steps: [{ args: ['mv', '--', need(input.path, 'the path of the submodule'), need(input.to, 'the new path')] }], network: false };
    case 'url':
      return { steps: [{ args: ['submodule', 'set-url', '--', need(input.path, 'the path of the submodule'), checked(RemoteUrl, need(input.url, 'a URL'))] }, { args: ['submodule', 'sync', '--', input.path] }], network: false };
    case 'delete':
      return { steps: [{ args: ['submodule', 'deinit', '-f', '--', need(input.path, 'the path of the submodule')] }, { args: ['rm', '-f', '--', input.path] }], network: false };
    case 'discard':
      return { steps: [{ args: ['submodule', 'update', '--init', '--force', '--', need(input.path, 'the path of the submodule')] }], network: false };
  }
}

export function createSubmodule(git: GitServer): SubmodulePart {
  const folderOf = (repo: string, sub: string): string => {
    const top = git.repos.pathOf(repo);
    if (top === null) throw new Error('The Repo is not open.');
    if (repoPathProblem(sub) !== null) throw new Error(`"${sub}" is not a path in the Repo.`);
    return path.join(top, ...sub.split('/'));
  };

  return {
    data: {},
    actions: {
      submoduleRun: async (input) => {
        const { steps, network } = submoduleSteps(input);
        const title = s4Titles[`submodule${input.step[0]?.toUpperCase()}${input.step.slice(1)}` as keyof typeof s4Titles];
        const links = input.step === 'delete' ? await linksOut(folderOf(input.repo, input.path)) : [];
        const run = () => git.queue.runOperation(input.repo, { kind: `submodule-${input.step}`, title: input.all === true && input.step === 'update' ? 'Update all submodules' : title, steps, network });
        return withoutLinks(links, run, ({ operation }) => operation.state === 'done');
      },
      submoduleCommits: async ({ repo, path: sub, from, to }) => {
        const folder = folderOf(repo, sub);
        if (!fs.existsSync(path.join(folder, '.git'))) return { rows: [] };
        const log = async (range: string) => {
          const result = await git.api.core.repos.read({ folder, args: ['log', '-n', '500', '--format=%H%x1f%s%x1f%an%x1f%at', range, '--'], kind: 'log', wait: 'user' });
          if (!result.ok) return [];
          return result.stdout.split('\n').flatMap((line) => {
            const [sha, subject, author, time] = line.split('\x1f');
            return sha === undefined || sha === '' ? [] : [{ sha, subject: subject ?? '', author: author ?? '', time: Number(time) * 1000 }];
          });
        };
        const forward = await log(`${from}..${to}`);
        return { rows: forward.length > 0 ? forward : await log(`${to}..${from}`) };
      },
      submodulePlan: async ({ repo, path: sub, step }) => {
        const folder = folderOf(repo, sub);
        if (!fs.existsSync(path.join(folder, '.git'))) return { lost: { files: [], total: 0 }, commits: [] };
        const readerAt = (at: string): Reader => ({ folder: at, read: (args, kind = 'meta', input) => git.api.core.repos.read({ folder: at, args, kind, wait: 'user', ...(input === undefined ? {} : { input }) }) });
        const reader = readerAt(folder);
        if (step === 'delete') {
          const files = parseStatusFiles((await reader.read(['status', '--porcelain', '-z', '--untracked-files=all'], 'status').then((result) => (result.ok ? result.stdout : ''))));
          const linked = await behindLinks(folder, files.map((file) => file.path));
          return { lost: listed(new Map(files.filter((file) => !linked.has(file.path)).map((file) => [file.path, file.untracked ? 'new' : 'changed']))), commits: [] };
        }
        const recorded = textOf(await readerAt(git.repos.pathOf(repo) ?? folder).read(['ls-files', '--stage', '--', `:(literal)${sub}`])).split(/\s+/)[1] ?? 'HEAD';
        const [lost, alone] = await Promise.all([lossesOf(reader, recorded), reader.read(['log', '-n', '10', '--format=%H%x1f%s', 'HEAD', '--not', '--branches', '--remotes', '--tags', recorded], 'log')]);
        const commits = textOf(alone).split('\n').flatMap((line) => {
          const [sha = '', subject = ''] = line.split('\x1f');
          return sha === '' ? [] : [{ sha, subject }];
        });
        return { lost, commits };
      },
    },
  };
}
