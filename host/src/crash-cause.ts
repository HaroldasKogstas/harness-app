export function crashCause(log: string, settingsFile: string): string {
  const causes: Array<[RegExp, (match: RegExpMatchArray) => string]> = [
    [/listen EADDRINUSE.*:(\d+)/g, (match) => `Another program uses port ${match[1]}. Close that program, or set another "port" in ${settingsFile}, then click Retry.`],
    [/listen EACCES.*:(\d+)/g, (match) => `Windows keeps port ${match[1]} for itself. Set another "port" in ${settingsFile}, then click Retry.`],
    [/ENOSPC|SQLITE_FULL|database or disk is full/g, () => 'The disk is full. Free some space, then click Retry.'],
  ];
  const last = causes
    .flatMap(([pattern, text]) => [...log.matchAll(pattern)].map((match) => ({ at: match.index, text: text(match) })))
    .sort((a, b) => a.at - b.at)
    .at(-1);
  return last === undefined ? '' : ` ${last.text}`;
}
