import { toolSummary, type ContentBlock, type ListedSession, type SessionModel, type TranscriptLine } from '@harness/extension-api';

export type ImageOf = (block: ContentBlock, index: number) => string;

export type MarkdownOptions = { image?: ImageOf; progress?: (done: number, total: number) => void };

const outputLimit = 2_000;
const outputHead = 1_500;
const outputTail = 500;

const str = (value: unknown): string => (typeof value === 'string' ? value : '');
const blocksOf = (line: TranscriptLine): readonly ContentBlock[] => (typeof line.content === 'string' ? [{ type: 'text', text: line.content }] : (line.content ?? []));
const tagOf = (text: string, name: string): string | undefined => new RegExp(`<${name}(?:\\s[^>]*)?>([\\s\\S]*?)</${name}>`).exec(text)?.[1];
const yaml = (value: string | null): string => (value === null ? '' : JSON.stringify(value));
const day = (time: number | null): string => (time === null ? '' : new Date(time).toISOString());

export function cutOutput(text: string): string {
  return text.length > outputLimit ? `${text.slice(0, outputHead)}\n…\n${text.slice(-outputTail)}` : text;
}

function fenced(text: string): string {
  const longest = Math.max(2, ...[...text.matchAll(/`+/g)].map((match) => match[0].length));
  const fence = '`'.repeat(longest + 1);
  return `${fence}\n${text}\n${fence}`;
}

function inline(text: string): string {
  const fence = '`'.repeat(Math.max(0, ...[...text.matchAll(/`+/g)].map((match) => match[0].length)) + 1);
  return fence.length === 1 ? `${fence}${text}${fence}` : `${fence} ${text} ${fence}`;
}

const folded = (summary: string, body: string): string => `<details><summary>${summary}</summary>\n\n${body}\n\n</details>`;

function resultParts(block: ContentBlock): { text: string; images: ContentBlock[] } {
  const content = block.content;
  if (typeof content === 'string') return { text: content, images: [] };
  const items = Array.isArray(content) ? (content as ContentBlock[]) : [];
  return { text: items.flatMap((item) => (item.type === 'text' ? [str(item.text)] : [])).join('\n'), images: items.filter((item) => item.type === 'image') };
}

export function renderMarkdown(model: SessionModel, session: ListedSession | undefined, options: MarkdownOptions = {}): string {
  let images = 0;
  const image = (block: ContentBlock): string => {
    images += 1;
    return options.image?.(block, images) ?? `*[Image ${images}]*`;
  };
  const byId = new Map(model.lines.map((line) => [line.uuid, line]));
  const results = new Map<string, ContentBlock>();
  for (const line of model.lines) for (const block of blocksOf(line)) if (block.type === 'tool_result') results.set(str(block.tool_use_id), block);
  const model_ = [...model.lines].reverse().find((line) => line.model !== undefined && line.model !== '<synthetic>')?.model ?? null;
  const name = session?.name ?? model.customTitles.at(-1) ?? model.aiTitles.at(-1) ?? null;
  const header = [
    '---',
    `name: ${yaml(name)}`,
    `project: ${yaml(session?.project?.name ?? null)}`,
    `project_path: ${yaml(session?.project?.path ?? null)}`,
    `session_id: ${model.sessionId}`,
    `origin: ${session?.origin ?? ''}`,
    `created: ${day(session?.created ?? null)}`,
    `last_activity: ${day(session?.lastActivity ?? null)}`,
    `model: ${yaml(model_)}`,
    '---',
  ];
  const parts: string[] = [header.join('\n'), `# ${name ?? model.sessionId}`];
  let speaker: 'you' | 'claude' | null = null;
  const say = (who: 'you' | 'claude'): void => {
    if (speaker !== who) parts.push(who === 'you' ? '## You' : '## Claude');
    speaker = who;
  };
  const total = model.mainLine.length;
  model.mainLine.forEach((uuid, index) => {
    if (index % 500 === 0) options.progress?.(index, total);
    const line = byId.get(uuid);
    if (line === undefined) return;
    if (line.kind === 'prompt') {
      say('you');
      for (const block of blocksOf(line)) {
        if (block.type === 'text' && str(block.text).trim() !== '') parts.push(str(block.text));
        if (block.type === 'image') parts.push(image(block));
      }
    } else if (line.kind === 'command') {
      const text = blocksOf(line).map((block) => str(block.text)).join('\n');
      const shell = tagOf(text, 'bash-input');
      const command = shell !== undefined ? `! ${shell.trim()}` : [`/${(tagOf(text, 'command-name') ?? '').trim().replace(/^\//, '')}`, (tagOf(text, 'command-args') ?? '').trim()].filter((part) => part !== '').join(' ');
      say('you');
      parts.push(inline(command));
    } else if (line.kind === 'compaction') {
      parts.push('---\n\n*Conversation compacted*\n\n---');
      speaker = null;
    } else if (line.kind === 'reply') {
      for (const block of blocksOf(line)) {
        if (block.type === 'text' && str(block.text).trim() !== '') {
          say('claude');
          parts.push(str(block.text));
        } else if (block.type === 'thinking' && str(block.thinking).trim() !== '') {
          say('claude');
          parts.push(folded('Thinking', str(block.thinking)));
        } else if (block.type === 'tool_use') {
          say('claude');
          const result = results.get(str(block.id));
          const call = inline(toolSummary(str(block.name), block.input, line.cwd));
          if (result === undefined) parts.push(call);
          else {
            const { text, images: found } = resultParts(result);
            const body = [text.trim() === '' ? '' : fenced(cutOutput(text)), ...found.map(image)].filter((part) => part !== '').join('\n\n');
            parts.push(body === '' ? call : `${call}\n\n${folded(result.is_error === true ? 'Error' : 'Output', body)}`);
          }
        }
      }
    }
  });
  options.progress?.(total, total);
  return `${parts.join('\n\n')}\n`;
}
