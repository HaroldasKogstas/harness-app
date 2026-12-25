import type { SessionModel, TranscriptLine } from '@harness/extension-api';
import type { ChatReport } from '@harness/protocol/chat';
import { perLines } from '../transcript/per-lines.ts';
import { apiErrorText } from '../transcript/rules.ts';

export type Arrival = { kind: 'peer' | 'task-notification'; text: string };

export type Reports = { names: ReadonlyMap<string, string>; tasks: ReadonlyMap<string, string>; handedBack: ReadonlySet<string> };

const tagOf = (text: string, name: string): string | undefined => new RegExp(`<${name}(?:\\s[^>]*)?>([\\s\\S]*?)</${name}>`).exec(text)?.[1];

const senderOf = (text: string, name: string): string | undefined => new RegExp(`<agent-message\\s[^>]*?\\b${name}="([^"]*)"`).exec(text)?.[1];

const handBack = /^\s*\[Subagent hand-back\]\s*/;
const preamble = /^The text below is the final report of a subagent[\s\S]*?The report follows:[ \t]*\r?\n/;
const agentSummary = /^(?:Background )?[Aa]gent "([\s\S]+)" ((?:finished|failed|was stopped|is waiting|didn't finish)[\s\S]*)$/;
const commandSummary = /^Background command "([\s\S]+)" (completed|failed|was stopped[^"]*?)(?: with exit code (\d+)| \(exit code (\d+)(?:: ([^"]+))?\))?$/;
const monitorSummary = /^Monitor (event: )?"([\s\S]+)"( stream ended)?$/;
const rawId = /^a[0-9a-f]{12,}$/;

const plainText = (text: string): string => text.replaceAll('&lt;', '<').replaceAll('&gt;', '>').replaceAll('&quot;', '"').replaceAll('&#39;', "'").replaceAll('&amp;', '&');

const withoutTags = (text: string): string => text.replace(/<\/?[a-z][\w-]*(?:\s[^>]*)?>/gi, '').trim();

export function arrivalOf(line: TranscriptLine): Arrival | null {
  if (line.kind === 'peer' || line.kind === 'task-notification') return { kind: line.kind, text: typeof line.content === 'string' ? line.content : (line.content ?? []).flatMap((block) => (typeof block.text === 'string' ? [block.text] : [])).join('\n\n') };
  return line.arrival ?? null;
}

export const taskEnded = (text: string): boolean => tagOf(text, 'status') !== undefined && !/ is waiting on /.test(tagOf(text, 'summary') ?? '');

const taskStart = /(?:running in background with ID: |Monitor started \(task |^agentId: )([\w-]+)/m;

const toldIn = perLines((lines) => {
  const calls = new Map(lines.flatMap((line) => (Array.isArray(line.content) ? line.content.flatMap((block) => (block.type === 'tool_use' && typeof block.id === 'string' ? [[block.id, (block.input as { description?: unknown } | undefined)?.description] as const] : [])) : [])));
  const handedBack = new Set(
    lines.flatMap((line) => {
      const arrival = arrivalOf(line);
      const from = arrival?.kind === 'peer' ? senderOf(arrival.text, 'from') : undefined;
      return from !== undefined && handBack.test(tagOf(arrival?.text ?? '', 'agent-message') ?? '') ? [from] : [];
    }),
  );
  const tasks = new Map(
    lines.flatMap((line) => {
      if (line.kind !== 'tool-result' || !Array.isArray(line.content)) return [];
      return line.content.flatMap((block) => {
        const said = typeof block.content === 'string' ? block.content : Array.isArray(block.content) ? String((block.content[0] as { text?: unknown } | undefined)?.text ?? '') : '';
        const id = taskStart.exec(said.slice(0, 600))?.[1];
        const title = calls.get(String(block.tool_use_id ?? ''));
        return id === undefined || typeof title !== 'string' || title === '' ? [] : [[id, title] as const];
      });
    }),
  );
  return { calls, handedBack, tasks };
});

export function reportsOf(session: SessionModel): Reports {
  const { calls, handedBack, tasks } = toldIn(session.lines);
  const names = new Map(
    session.subagents.flatMap((subagent) => {
      const asked = calls.get(subagent.toolUseId ?? '');
      const name = typeof asked === 'string' && asked !== '' ? asked : (subagent.description ?? subagent.agentType);
      return name === undefined || name === '' ? [] : [[subagent.agentId, name] as const];
    }),
  );
  for (const [id, title] of tasks) if (rawId.test(id) && !names.has(id)) names.set(id, title);
  return { names, tasks, handedBack };
}

function headOf(summary: string): Pick<ChatReport, 'title' | 'from' | 'failed'> {
  const agent = agentSummary.exec(summary);
  if (agent !== null) return { title: `${agent[1]} ${(agent[2] ?? '').replace(/(?<=^failed: )[\s\S]+$/, apiErrorText).replace(/^was stopped by user$/, 'was stopped by you')}`, from: 'agent', ...(/^(?:failed|didn't)/.test(agent[2] ?? '') ? { failed: true } : {}) };
  const command = commandSummary.exec(summary);
  if (command !== null) {
    const [, name, end, failedWith, endedWith, why] = command;
    const code = failedWith ?? endedWith ?? '0';
    return { title: `${name} ${end === 'completed' ? 'finished' : end}${why !== undefined ? `: ${why}` : code === '0' ? '' : ` (exit code ${code})`}`, from: 'command', ...(end === 'failed' ? { failed: true } : {}) };
  }
  const monitor = monitorSummary.exec(summary);
  if (monitor !== null) return { title: `${monitor[1] === undefined ? 'Monitor ended' : 'Monitor'}: ${monitor[2]}`, from: 'monitor' };
  return { title: summary || 'A background task reported back' };
}

function bodyOf(text: string): string {
  const said = (tagOf(text, 'result') ?? tagOf(text, 'event'))?.trim();
  if (said !== undefined) return said;
  const file = tagOf(text, 'output-file')?.trim() ?? '';
  if (file !== '') return `The output is in \`${file}\`.`;
  return tagOf(text, 'task-id') === undefined ? withoutTags(text) : '';
}

export function reportOf({ names, handedBack }: Pick<Reports, 'names' | 'handedBack'>, { kind, text }: Arrival, line: Pick<TranscriptLine, 'uuid' | 'timestamp'>): ChatReport | null {
  const time = line.timestamp ?? null;
  if (kind === 'peer') {
    const from = senderOf(text, 'from') ?? '';
    const name = names.get(from) ?? (from === '' || rawId.test(from) ? 'A subagent' : from);
    const body = tagOf(text, 'agent-message') ?? text;
    const said = body.replace(handBack, '');
    const report = preamble.test(said) ? said.replace(preamble, '').replace(/^ {2}/gm, '') : said;
    return { kind: 'report', id: line.uuid, title: handBack.test(body) ? `${name} reported back` : `${name} sent a message`, text: report.trim(), time, from: 'agent' };
  }
  const agent = tagOf(text, 'task-id')?.trim() ?? '';
  if (handedBack.has(agent) && tagOf(text, 'status')?.trim() === 'completed') return null;
  return { kind: 'report', id: line.uuid, ...headOf(plainText(tagOf(text, 'summary')?.trim() ?? '')), text: bodyOf(text), time };
}
