const mainScript = /<script[^>]*type="module"[^>]*src="([^"]+)"/;

export function scriptOf(page: string): string | null {
  return mainScript.exec(page)?.[1] ?? null;
}

export async function hasNewPage(): Promise<boolean> {
  try {
    const response = await fetch(`${location.pathname}${location.search}`, { cache: 'no-store' });
    const next = response.ok ? scriptOf(await response.text()) : null;
    return next !== null && document.querySelector(`script[src="${CSS.escape(next)}"]`) === null;
  } catch {
    return false;
  }
}
