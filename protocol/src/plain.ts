const fence = /^[ \t]*(?:`{3,}|~{3,})[^\n]*$/gm;
const codeSpan = /(`+)([^`\n](?:[^\n]*?[^`\n])?)\1(?!`)/g;
const image = /!\[([^\]\n]*)\]\([^)\n]*\)/g;
const link = /\[([^\]\n]+)\]\((?:[^()\n]|\([^()\n]*\))*\)/g;
const lineStart = /^[ \t]*(?:#{1,6}[ \t]+|>[ \t]?|[-*+][ \t]+)+/gm;
const strong = /\*\*(?=\S)([^\n]*?\S)\*\*/g;
const strongLine = /(?<![\w\\])__(?=\S)([^\n]*?\S)__(?!\w)/g;
const emphasis = /(?<![\w*\\])\*(?=[^\s*])([^*\n]*?[^\s*])\*(?![\w*])/g;
const emphasisLine = /(?<![\w\\/])_(?=[^\s_])([^_\n]*?[^\s_])_(?![\w/])/g;
const struck = /~~(?=\S)([^\n]*?\S)~~/g;
const escaped = /\\(\*)|(?<![\w:.\\/])\\([_`~#[\]])/g;

export function plainMarkdown(text: string): string {
  const spans: string[] = [];
  return text
    .replace(fence, '')
    .replace(codeSpan, (_whole, _ticks: string, code: string) => `\u0000${spans.push(code.replace(/^ (.*[^ ].*) $/, '$1')) - 1}\u0000`)
    .replace(image, '$1')
    .replace(link, '$1')
    .replace(lineStart, '')
    .replace(strong, '$1')
    .replace(strongLine, '$1')
    .replace(emphasis, '$1')
    .replace(emphasisLine, '$1')
    .replace(struck, '$1')
    .replace(escaped, '$1$2')
    .replace(/\u0000(\d+)\u0000/g, (_whole, index: string) => spans[Number(index)] ?? '');
}
