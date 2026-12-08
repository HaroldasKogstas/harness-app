const badParts: ReadonlyArray<[RegExp, string]> = [
  [/\s/, 'A name cannot have a space.'],
  [/\.\./, 'A name cannot have "..".'],
  [/[~^:?*[\\\x00-\x1f\x7f]/, 'A name cannot have ~ ^ : ? * [ or \\.'],
  [/@\{/, 'A name cannot have "@{".'],
  [/^@$/, 'A name cannot be "@".'],
  [/^-/, 'A name cannot start with "-".'],
  [/(^|\/)\./, 'A part of a name cannot start with ".".'],
  [/\.lock(\/|$)/, 'A part of a name cannot end with ".lock".'],
  [/\/\/|^\/|\/$/, 'A name cannot start or end with "/", or have "//".'],
  [/\.$/, 'A name cannot end with ".".'],
];

export function refNameProblem(name: string): string | null {
  for (const [pattern, text] of badParts) if (pattern.test(name)) return text;
  return null;
}

export function nameClash(name: string, existing: readonly string[], noun: 'branch' | 'tag'): string | null {
  const lower = name.toLowerCase();
  for (const item of existing) {
    const other = item.toLowerCase();
    if (other === lower) return `A ${noun} with this name exists: ${item}`;
    if (lower.startsWith(`${other}/`)) return `The ${noun} ${item} exists, so ${name} cannot be in a folder of that name.`;
    if (other.startsWith(`${lower}/`)) return `The folder ${name} has the ${noun} ${item}, so a ${noun} cannot have this name.`;
  }
  return null;
}

export type NameAnswer = { name: string; error: string | null };

export function nameWarning(name: string, answer: NameAnswer | null): string | null {
  if (name === '') return null;
  return refNameProblem(name) ?? (answer !== null && answer.name === name ? answer.error : null);
}
