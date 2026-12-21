import { randomUUID } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { z } from '@harness/extension-api';
import type { GitServer } from '../../server.ts';
import { argsOf, repoPathProblem, type DiffSpec, type GitPart } from '../../shared.ts';

export type ToolsPart = GitPart<never, 'toolRun'>;

type Spec = z.infer<typeof DiffSpec>;
export type Side = { rev: string; path: string } | { file: string } | null;

export function diffSides(spec: Spec, file: string, oldPath: string | null): { local: Side; remote: Side } {
  const old = oldPath ?? file;
  switch (spec.kind) {
    case 'commit':
      return { local: { rev: `${spec.sha}^`, path: old }, remote: { rev: spec.sha, path: file } };
    case 'range':
      return { local: { rev: spec.from, path: old }, remote: { rev: spec.to, path: file } };
    case 'stash':
      return { local: { rev: `${spec.sha}^1`, path: old }, remote: { rev: spec.sha, path: file } };
    case 'worktree':
      return { local: { rev: ':', path: old }, remote: { file } };
    case 'index':
      return { local: { rev: 'HEAD', path: old }, remote: { rev: ':', path: file } };
    case 'commit-to-worktree':
      return { local: { rev: spec.sha, path: old }, remote: { file } };
  }
}

const labelOf = (rev: string): string => (rev === ':' ? 'index' : rev.replace(/[^\w]/g, '_').slice(0, 12));

export function createTools(git: GitServer): ToolsPart {
  return {
    data: {},
    actions: {
      toolRun: async ({ repo, tool, spec, path: file, oldPath }) => {
        const folder = git.repos.pathOf(repo);
        if (folder === null) return { error: 'The Repo is not open.' };
        const chosen = git.api.settings.get('externalDiffTools').find((item) => item.name === tool);
        if (chosen === undefined) return { error: `No external diff tool named ${tool}. Add it in the Git section of the Settings page.` };
        const dir = path.join(os.tmpdir(), 'harness-diff-tool', randomUUID().slice(0, 8));
        await fs.promises.mkdir(dir, { recursive: true });
        const base = path.posix.basename(file.replaceAll('\\', '/'));
        const ext = path.extname(base);
        const stem = base.slice(0, base.length - ext.length);
        const place = async (side: Side): Promise<string> => {
          if (side !== null && 'file' in side && repoPathProblem(side.file) === null) {
            const full = path.join(folder, side.file);
            if (fs.existsSync(full)) return full;
          }
          if (side !== null && 'rev' in side) {
            const target = path.join(dir, `${stem}.${labelOf(side.rev)}${ext}`);
            const saved = await git.commit.actions.saveFile({ repo, rev: side.rev, path: side.path, to: target });
            if (saved.path !== null) return saved.path;
          }
          const empty = path.join(dir, `${stem}.empty${ext}`);
          await fs.promises.writeFile(empty, '');
          return empty;
        };
        const sides = diffSides(spec, file, oldPath ?? null);
        const local = await place(sides.local);
        const remote = await place(sides.remote);
        const { args, unknown } = argsOf(chosen.args, { local, remote, base: '', merged: remote, name: file });
        if (unknown.length > 0) return { error: `The arguments of ${chosen.name} use unknown values: ${unknown.map((name) => `\${${name}}`).join(', ')}.` };
        const started = await git.api.core.programs.start({ command: chosen.program, args, cwd: folder });
        return { error: started.error };
      },
    },
  };
}
