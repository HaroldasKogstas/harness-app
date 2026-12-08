const barePath = /(?<![\w:\\/.~%$-])(?:[A-Za-z]:[\\/]|(?:%[A-Za-z_]\w*%|\$env:[A-Za-z_]\w*)(?![\w%]))[^\s<>"'`|*?]*/gi;

const bareName = /(?<![\w:\\/.~@#-])[\w-][\w.-]*\.[A-Za-z]\w*(?![\w\\/@-])/g;

const picturePath = /(?<![\w:\\/.~%$-])(?:[A-Za-z]:[\\/]|%[A-Za-z_]\w*%[\\/]|\$env:[A-Za-z_]\w*[\\/]|~[\\/]|\/(?:[A-Za-z]|tmp)\/)[^\n\r<>"|*?:`]*?\.(?:png|jpe?g|gif|webp|bmp|avif)(?![\w-]|\.\w)/gi;

export function picturePathsOf(text: string): Array<{ index: number; text: string }> {
  return [...text.matchAll(picturePath)].map((match) => ({ index: match.index, text: match[0] }));
}

export function barePathsOf(text: string): Array<{ index: number; text: string }> {
  return [...text.matchAll(barePath)].flatMap((match) => {
    const value = match[0].replace(/[.,;:!?)\]}]+$/, '');
    return /^(?:[A-Za-z]:[\\/][^\\/]|%[A-Za-z_]\w*%(?:[\\/]|$)|\$env:[A-Za-z_]\w*(?:[\\/]|$))/i.test(value) ? [{ index: match.index, text: value }] : [];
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
