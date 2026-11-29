import fs from 'node:fs';

type Line = Record<string, unknown>;

const filler = 'Made-up output of the long test Session. ';

export function longTranscriptLines(turns: number, sessionId: string): Line[] {
  const base = Date.UTC(2026, 8, 1, 8, 0, 0);
  const lines: Line[] = [];
  let parent: string | null = null;
  let second = 0;
  const push = (uuid: string, extra: Line): void => {
    lines.push({ parentUuid: parent, isSidechain: false, cwd: 'C:\\work\\long', sessionId, version: '2.1.290', gitBranch: 'main', entrypoint: 'cli', uuid, timestamp: new Date(base + (second += 7) * 1000).toISOString(), ...extra });
    parent = uuid;
  };
  for (let turn = 0; turn < turns; turn++) {
    push(`L${turn}-p`, { type: 'user', message: { role: 'user', content: `Question ${turn} of the long Session.` }, origin: { kind: 'human' }, promptSource: 'typed' });
    push(`L${turn}-t`, { type: 'assistant', message: { id: `msg-L${turn}-1`, role: 'assistant', model: 'claude-opus-5-5', content: [{ type: 'thinking', thinking: '', signature: 's' }], stop_reason: null, usage: { output_tokens: 10 } } });
    push(`L${turn}-c`, {
      type: 'assistant',
      message: { id: `msg-L${turn}-1`, role: 'assistant', model: 'claude-opus-5-5', content: [{ type: 'tool_use', id: `toolu-L${turn}`, name: 'Bash', input: { command: `npm run step ${turn}` } }], stop_reason: 'tool_use', usage: { output_tokens: 30 } },
    });
    push(`L${turn}-r`, { type: 'user', message: { role: 'user', content: [{ type: 'tool_result', tool_use_id: `toolu-L${turn}`, content: filler.repeat(780) }] } });
    for (let note = 0; note < 4; note++) {
      push(`L${turn}-n${note}`, { type: 'assistant', message: { id: `msg-L${turn}-2`, role: 'assistant', model: 'claude-opus-5-5', content: [{ type: 'text', text: `Step ${note} of turn ${turn} is done.` }], stop_reason: null, usage: { output_tokens: 5 } } });
    }
    push(`L${turn}-a`, { type: 'assistant', message: { id: `msg-L${turn}-3`, role: 'assistant', model: 'claude-opus-5-5', content: [{ type: 'text', text: `Answer ${turn} of the long Session.` }], stop_reason: 'end_turn', usage: { output_tokens: 20 } } });
    push(`L${turn}-d`, { type: 'system', subtype: 'turn_duration', durationMs: 42000 });
    if (turn % 25 === 10) {
      push(`L${turn}-h`, { type: 'user', message: { role: 'user', content: `Another Claude session sent a message: <agent-message from="helper ${turn}">[Subagent hand-back] Made-up report ${turn}.</agent-message>` }, origin: { kind: 'peer', handback: true } });
      push(`L${turn}-ha`, { type: 'assistant', message: { id: `msg-L${turn}-4`, role: 'assistant', model: 'claude-opus-5-5', content: [{ type: 'text', text: `Report ${turn} read.` }], stop_reason: 'end_turn', usage: { output_tokens: 5 } } });
    }
  }
  return lines;
}

export function writeLongTranscript(file: string, turns: number, sessionId: string): void {
  fs.writeFileSync(file, longTranscriptLines(turns, sessionId).map((line) => `${JSON.stringify(line)}\n`).join(''));
}
