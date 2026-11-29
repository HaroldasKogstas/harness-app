const safeTypes = new Set(['md', 'txt', 'log', 'csv', 'tsv', 'pdf', 'docx', 'xlsx', 'pptx', 'html', 'png', 'jpg', 'jpeg', 'gif', 'webp', 'mp4', 'mov', 'webm', 'mp3', 'wav']);

export function showsInExplorer(file: string): boolean {
  const name = (file.split(/[\\/]/).pop() ?? '').split(':')[0]?.replace(/[. ]+$/, '') ?? '';
  const dot = name.lastIndexOf('.');
  return dot <= 0 || !safeTypes.has(name.slice(dot + 1).toLowerCase());
}

export const isRemotePath = (target: string): boolean => /^[\\/]{2}/.test(target.trim());

export const isDrivePath = (target: string): boolean => /^[A-Za-z]:[\\/]/.test(target);
