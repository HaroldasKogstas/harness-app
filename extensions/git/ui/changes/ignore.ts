export type IgnoreKind = 'file' | 'extension' | 'folder';

const escape = (text: string): string => text.replace(/[\\*?[\]]/g, '\\$&').replace(/ +$/, (spaces) => spaces.replaceAll(' ', '\\ '));

export const extensionOf = (file: string): string | null => {
  const name = file.split('/').at(-1) ?? file;
  const dot = name.lastIndexOf('.');
  return dot > 0 && dot < name.length - 1 ? name.slice(dot) : null;
};

export const folderOf = (file: string): string | null => {
  const folder = file.split('/').slice(0, -1).join('/');
  return folder === '' ? null : folder;
};

export function ignorePattern(file: string, kind: IgnoreKind): string {
  if (kind === 'extension') return `*${escape(extensionOf(file) ?? '')}`;
  if (kind === 'folder') return `/${escape(folderOf(file) ?? '')}/`;
  return `/${escape(file)}`;
}
