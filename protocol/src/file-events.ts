const gitStateFiles = ['head', 'index', 'packed-refs'];

const unityWorkFolders = ['library', 'temp', 'logs', 'obj'];

export function skippedFileEvent(name: string, unity: boolean): boolean {
  const [first = '', second = '', ...rest] = name.toLowerCase().split(/[\\/]/);
  if (first === '.git') return second !== 'refs' && !(rest.length === 0 && gitStateFiles.includes(second));
  if (first === '.claude' && second === 'worktrees') return true;
  return unity && unityWorkFolders.includes(first);
}

export function skippedFolders(unity: boolean): string[] {
  return ['.git', '.claude\\worktrees', ...(unity ? unityWorkFolders : [])];
}
