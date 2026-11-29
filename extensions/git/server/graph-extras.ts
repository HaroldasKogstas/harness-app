import path from 'node:path';
import type { z } from '@harness/extension-api';
import type { GitServer } from '../server.ts';
import { Marks, type GitPart } from '../shared.ts';

export type GraphExtrasPart = GitPart<'marks', 'mergeGraph' | 'setMarks'>;

type MarksData = z.infer<typeof Marks>;

const noMarks: MarksData = { authors: {}, trackers: [] };
const shownRows = 60;

export function createGraphExtras(git: GitServer): GraphExtrasPart {
  const { api } = git;

  const nameOf = async (repo: string): Promise<string> => {
    const data = await Promise.resolve(git.state.data.repo(repo)).catch(() => null);
    return `marks:${data?.commonDir ? path.resolve(data.commonDir).toLowerCase() : repo}`;
  };

  const readMarks = async (repo: string): Promise<MarksData> => {
    const [row] = await api.store.all<{ value: string | null }>('SELECT value FROM ext_git_state WHERE name = ?', [await nameOf(repo)]);
    const parsed = Marks.safeParse(JSON.parse(row?.value ?? 'null'));
    return parsed.success ? parsed.data : noMarks;
  };

  return {
    data: {
      marks: (repo) => readMarks(repo),
    },
    actions: {
      mergeGraph: async ({ repo, sha }) => ({ rows: (await git.log.mergeRows(repo, sha)).slice(0, shownRows) }),
      setMarks: async ({ repo, authors, trackers }) => {
        const now = await readMarks(repo);
        const next: MarksData = { authors: authors ?? now.authors, trackers: trackers ?? now.trackers };
        await api.store.run('INSERT INTO ext_git_state (name, value) VALUES (?, ?) ON CONFLICT (name) DO UPDATE SET value = excluded.value', [await nameOf(repo), JSON.stringify(next)]);
        for (const open of git.repos.openIds()) api.changed('marks', open);
        api.changed('marks', repo);
        return null;
      },
    },
  };
}
