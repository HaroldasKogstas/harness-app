const hyperlink = /\x1b\]8;[^;\x07\x1b]*;(https:\/\/[^\x07\x1b\s]+)(?:\x07|\x1b\\)/;
const escapes = /\x1b\][^\x07\x1b]*(?:\x07|\x1b\\)|\x1b\[[0-?]*[ -/]*[@-~]/g;

export function needsSignIn(error: unknown, text: string): boolean {
  return error === 'authentication_failed' || /\brun \/login\b/i.test(text);
}

export function signInLink(output: string): string | null {
  const linked = hyperlink.exec(output)?.[1];
  if (linked !== undefined) return linked;
  return /https:\/\/\S+/.exec(output.replace(escapes, ''))?.[0] ?? null;
}
