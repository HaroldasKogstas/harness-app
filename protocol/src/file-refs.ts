const barePath = /(?<![\w:\\/.~%$-])(?:[A-Za-z]:[\\/]|\\\\[\w-]+\\|(?:%[A-Za-z_]\w*%|\$env:[A-Za-z_]\w*)(?![\w%]))[^\s<>"'`|*?]*/gi;

const bareName = /(?<![\w:\\/.~@#-])[\w-][\w.-]*\.[A-Za-z]\w*(?![\w\\/@-])/g;

const start = /(?<![\w:\\/.~%$-])(?:[A-Za-z]:[\\/]|\\\\[\w-]+\\|%[A-Za-z_]\w*%[\\/]|\$env:[A-Za-z_]\w*[\\/]|~[\\/]|\/(?:[A-Za-z]|tmp)\/)/.source;

const pathStart = new RegExp(`(?:${start}|${/(?<![\w:\\/.~%$-])\\\\[\w-]+(?:\.[\w-]+)+\\/.source})(?=[^\\s\\\\/])`, 'gi');

const picturePath = new RegExp(`${start}${/(?:(?!\s\\\\)[^\n\r<>"|*?:`])*?\.(?:png|jpe?g|gif|webp|bmp|avif)(?![\w-]|\.\w)/.source}`, 'gi');

export function picturePathsOf(text: string): Array<{ index: number; text: string }> {
  return [...text.matchAll(picturePath)].map((match) => ({ index: match.index, text: match[0] }));
}

export function barePathsOf(text: string): Array<{ index: number; text: string }> {
  return [...text.matchAll(barePath)].flatMap((match) => {
    const value = match[0].replace(/[.,;:!?)\]}]+$/, '');
    return /^(?:[A-Za-z]:[\\/][^\\/]|\\\\[\w-]+\\[^\\/]|%[A-Za-z_]\w*%(?:[\\/]|$)|\$env:[A-Za-z_]\w*(?:[\\/]|$))/i.test(value) ? [{ index: match.index, text: value }] : [];
  });
}

const codeOrPath = new RegExp(`${/^ {0,3}(`{3,}|~{3,})[^]*?(?:^ {0,3}\1|$(?![^]))|(?<!`)(`+)(?!`)[^]*?(?<!`)\2(?!`)/.source}|${barePath.source}`, 'gim');

export const keepSlashes = (markdown: string): string =>
  markdown.replace(codeOrPath, (part: string, fence?: string, code?: string) => (fence ?? code) === undefined ? part.replace(/\\(?=[!-/:-@[-`{-~])/g, '\\\\') : part);

export type PathSpan = { index: number; options: string[]; sure: string | null };

const cutsMax = 16;

const openings: Readonly<Record<string, string>> = { ')': '(', ']': '[', '}': '{' };

function trimmed(text: string): string {
  const cut = text.replace(/[\s.,;:!?'@([{]+$/, '');
  const last = cut.at(-1) ?? '';
  const open = openings[last];
  return open === undefined || cut.split(open).length >= cut.split(last).length ? cut : trimmed(cut.slice(0, -1));
}

const withoutLines = (text: string): string => text.replace(/#L\d+(?:-\d+)?$/, '');

export function pathSpansOf(text: string): PathSpan[] {
  const pictures = new Map(picturePathsOf(text).map((item) => [item.index, item.text]));
  const starts = [...text.matchAll(pathStart)];
  return starts.flatMap((match, place): PathSpan[] => {
    const quote = /["'`]/.exec(text[match.index - 1] ?? '')?.[0];
    const rest = text.slice(match.index + match[0].length, quote === undefined ? starts[place + 1]?.index : undefined);
    const body = (/^[^\n\r<>"|*?:`]*/.exec(rest)?.[0] ?? '').split(quote === "'" ? "'" : '\n')[0] ?? '';
    const whole = match[0] + body;
    const closed = quote !== undefined && text[match.index + whole.length] === quote;
    const ends = [...[...body.matchAll(/\s+/g)].map((space) => space.index), body.length].slice(0, cutsMax);
    const cuts = [...new Set(ends.map((end) => trimmed(match[0] + body.slice(0, end))))];
    const picture = pictures.get(match.index);
    const options = [...new Set([...(closed ? [whole] : []), ...cuts, ...cuts.map(withoutLines), ...(picture === undefined ? [] : [picture])])].filter((cut) => cut.length > match[0].length).sort((a, b) => b.length - a.length);
    const sure = closed ? whole : (picture ?? (cuts.length === 1 && cuts[0] !== undefined ? withoutLines(cuts[0]) : null));
    return options.length === 0 ? [] : [{ index: match.index, options, sure }];
  });
}

export function bareNamesOf(text: string): Array<{ index: number; text: string }> {
  return [...text.matchAll(bareName)].map((match) => ({ index: match.index, text: match[0] }));
}

export function bareRefsOf(text: string): Array<{ index: number; text: string }> {
  const paths = barePathsOf(text);
  const names = bareNamesOf(text).filter((name) => !paths.some((item) => name.index < item.index + item.text.length && item.index < name.index + name.text.length));
  return [...paths, ...names].sort((a, b) => a.index - b.index);
}
