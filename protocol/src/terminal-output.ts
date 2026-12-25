export const terminalLines = 5000;

export const terminalChars = 2 * 1024 * 1024;

const spare = 1.25;

export const outputFolderName = (owner: string): string => (owner.startsWith('tab:') ? `new-${owner.slice(4)}` : owner.replace(/:/g, '-'));

export type OutputTail = { append(data: string): void; text(): string };

export function createOutputTail(maxLines = terminalLines, maxChars = terminalChars): OutputTail {
  let chunks: string[] = [];
  let ends = 0;
  let size = 0;
  const count = (data: string): number => {
    let found = 0;
    for (let at = data.indexOf('\n'); at >= 0; at = data.indexOf('\n', at + 1)) found++;
    return found;
  };
  const cut = (): string => {
    let text = chunks.join('');
    let at = -1;
    while (ends >= maxLines) {
      at = text.indexOf('\n', at + 1);
      ends--;
    }
    text = text.slice(at + 1);
    if (text.length > maxChars) {
      text = text.slice(-maxChars);
      ends = count(text);
    }
    size = text.length;
    chunks = [text];
    return text;
  };
  return {
    append(data) {
      chunks.push(data);
      size += data.length;
      ends += count(data);
      if (ends >= maxLines * spare || size > maxChars * spare) cut();
    },
    text: cut,
  };
}
