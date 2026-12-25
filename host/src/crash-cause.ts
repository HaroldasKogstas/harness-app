import path from 'node:path';

export function crashCause(log: string, settingsFile: string): string {
  const causes: Array<[RegExp, (match: RegExpMatchArray) => string]> = [
    [/listen EADDRINUSE.*:(\d+)/g, (match) => `Another program uses port ${match[1]}. Close that program, or set another "port" in ${settingsFile}, then click Retry.`],
    [/listen EACCES.*:(\d+)/g, (match) => `Windows keeps port ${match[1]} for itself. Set another "port" in ${settingsFile}, then click Retry.`],
    [/database disk image is malformed|file is not a database/g, () => `The file side-store.db in ${path.dirname(settingsFile)} is damaged. Rename it, then click Retry: the Harness then uses its newest copy of the file. Your Sessions are complete.`],
    [/attempt to write a readonly database/g, () => `Windows does not let the Harness write into ${path.dirname(settingsFile)}. Take "Read-only" away from side-store.db there, then click Retry.`],
    [/database is locked/g, () => `Another program holds side-store.db in ${path.dirname(settingsFile)}. Close that program, then click Retry.`],
    [/ENOSPC|SQLITE_FULL|database or disk is full/g, () => 'The disk is full. Free some space, then click Retry.'],
  ];
  const last = causes
    .flatMap(([pattern, text]) => [...log.matchAll(pattern)].map((match) => ({ at: match.index, text: text(match) })))
    .sort((a, b) => a.at - b.at)
    .at(-1);
  return last === undefined ? '' : ` ${last.text}`;
}
