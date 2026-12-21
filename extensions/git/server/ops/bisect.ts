import type { GitServer } from '../../server.ts';
import { Revision, checked, s4Titles, type GitPart } from '../../shared.ts';

export type BisectPart = GitPart<'bisectState', 'bisect'>;

export type BisectRefs = { good: string[]; bad: string[]; skipped: string[] };

export function parseBisectRefs(text: string): BisectRefs {
  const refs: BisectRefs = { good: [], bad: [], skipped: [] };
  for (const line of text.split('\n')) {
    const [name = '', sha = ''] = line.trim().split('\0');
    if (sha === '') continue;
    if (name === 'refs/bisect/bad') refs.bad.push(sha);
    else if (name.startsWith('refs/bisect/good-')) refs.good.push(sha);
    else if (name.startsWith('refs/bisect/skip-')) refs.skipped.push(sha);
  }
  return refs;
}

export function bisectStepsLeft(text: string): number | null {
  const value = (name: string): number | null => {
    const found = new RegExp(`^${name}=(\\d+)$`, 'm').exec(text);
    return found === null ? null : Number(found[1]);
  };
  const all = value('bisect_all');
  if (all === null) return null;
  return all <= 1 ? 0 : (value('bisect_steps') ?? 0) + 1;
}

export function createBisect(git: GitServer): BisectPart {
  const { api } = git;

  const active = async (repo: string): Promise<boolean> => (await Promise.resolve(git.state.data.repo(repo)).catch(() => null))?.state?.kind === 'bisect';

  return {
    data: {
      bisectState: async (repo) => {
        const folder = git.repos.pathOf(repo);
        if (folder === null || !(await active(repo))) return null;
        const read = (args: string[], key: string) => api.core.repos.read({ folder, args, kind: 'refs', key, wait: 'user' });
        const [refsRead, headRead] = await Promise.all([read(['for-each-ref', '--format=%(refname)%00%(objectname)', 'refs/bisect'], 'bisect-refs'), read(['rev-parse', '-q', '--verify', 'HEAD^{commit}'], 'bisect-head')]);
        if (!refsRead.ok) return null;
        const refs = parseBisectRefs(refsRead.stdout);
        const [bad] = refs.bad;
        let left: number | null = null;
        if (bad !== undefined && refs.good.length > 0) {
          const vars = await read(['rev-list', '--bisect-vars', bad, '--not', ...refs.good], 'bisect-vars');
          left = vars.ok ? bisectStepsLeft(vars.stdout) : null;
        }
        return { ...refs, current: headRead.ok ? headRead.stdout.trim() || null : null, left };
      },
    },
    actions: {
      bisect: async ({ repo, step, sha, expect }) => {
        const steps: Array<{ args: string[] }> = [];
        if (step === 'start') steps.push({ args: ['bisect', 'start', ...(sha === undefined ? [] : [checked(Revision, sha)])] });
        else if (step === 'end') steps.push({ args: ['bisect', 'reset'] });
        else {
          if (!(await active(repo))) steps.push({ args: ['bisect', 'start'] });
          steps.push({ args: ['bisect', step, ...(sha === undefined ? [] : [checked(Revision, sha)])] });
        }
        const result = await git.queue.runOperation(repo, { kind: 'bisect', title: s4Titles.bisect, steps, network: false, ...(expect === undefined ? {} : { expect }) });
        api.changed('bisectState', repo);
        return result;
      },
    },
  };
}
