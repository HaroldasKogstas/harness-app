import { z } from '@harness/extension-api';
import { refNameProblem } from '../ref-names.ts';

const control = /[\x00-\x1f\x7f]/;
const lineBreak = /[\0\r\n]/;

const formed = (most: number, problem: (value: string) => string | null) =>
  z
    .string()
    .min(1, 'The value cannot be empty.')
    .max(most, `The value cannot be longer than ${most} characters.`)
    .superRefine((value, context) => {
      const text = problem(value);
      if (text !== null) context.addIssue({ code: 'custom', message: text });
    });

const checkedBy = (problem: (value: string) => string | null) =>
  z.string().superRefine((value, context) => {
    const text = problem(value);
    if (text !== null) context.addIssue({ code: 'custom', message: text });
  });

const revisionProblem = (value: string): string | null => {
  if (value.startsWith('-')) return 'A revision cannot start with "-".';
  if (control.test(value)) return 'A revision cannot have a control character.';
  if (/\s/.test(value)) return 'A revision cannot have a space.';
  return null;
};

const urlProblem = (value: string): string | null => {
  const url = value.trim();
  if (url.startsWith('-')) return 'A URL cannot start with "-".';
  if (control.test(url)) return 'A URL cannot have a control character.';
  if (/^[A-Za-z0-9+.-]+::/.test(url)) return 'The Harness does not use a URL of the form <transport>::<address>.';
  return null;
};

const gitPart = (part: string): boolean => {
  const name = (part.toLowerCase().split(':')[0] ?? '').replace(/[. ]+$/, '');
  return name === '.git' || /^git~\d+$/.test(name);
};

export const hasGitPart = (file: string): boolean => file.split(/[\\/]/).some(gitPart);

export function repoPathProblem(value: string): string | null {
  if (lineBreak.test(value)) return 'A path cannot have a line break.';
  if (/^[\\/]/.test(value) || /^[a-z]:/i.test(value)) return 'A path in the Repo cannot be a full path.';
  const parts = value.split(/[\\/]/);
  if (parts.includes('..')) return 'A path in the Repo cannot have a ".." part.';
  if (parts.some(gitPart)) return 'A path in the Repo cannot have a .git part.';
  return null;
}

const fullPathProblem = (value: string): string | null => (lineBreak.test(value) ? 'A path cannot have a line break.' : null);

export const saveTargetProblem = (value: string): string | null => fullPathProblem(value) ?? (hasGitPart(value) ? 'A file cannot be saved into a .git folder.' : null);

export const RefName = formed(250, refNameProblem);

export const Revision = formed(500, revisionProblem);

export const RefPrefix = checkedBy((value) => (value === '' ? null : (revisionProblem(value)?.replace('A revision', 'A prefix') ?? null))).max(250, 'A prefix cannot be longer than 250 characters.');

export const RemoteUrl = formed(4096, urlProblem);

export const RepoPath = checkedBy(repoPathProblem);

export const FullPath = checkedBy(fullPathProblem);

export const SaveTarget = checkedBy(saveTargetProblem);

export const FreeText = z.string().refine((value) => !value.includes('\0'), 'A text cannot have a NUL character.');

export function checked(form: z.ZodType<string>, value: string): string {
  const parsed = form.safeParse(value);
  if (!parsed.success) throw new Error(parsed.error.issues[0]?.message ?? 'The value is not valid.');
  return parsed.data;
}
