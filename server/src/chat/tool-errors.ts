import { hookReason } from '../transcript/hook-words.ts';
import { apiErrorText } from '../transcript/rules.ts';

export type ToolError = { kind: 'refused' | 'stopped' | 'error'; text: string };

const said = /To tell you how to proceed, the user said:\s*([\s\S]*?)(?:\n\nNote: The user's next message|$)/;

const answers: Readonly<Record<string, string>> = {
  'The user wants to keep planning.': 'You want to keep planning.',
  'The user approved the plan with a clear context.': 'You approved the plan. The work starts with a clear context.',
  'The user did not answer.': 'You gave no answer.',
};

const unfinished: ReadonlyArray<readonly [RegExp, ToolError]> = [
  [/^\[Tool call refused by user\]/, { kind: 'refused', text: 'You refused this call.' }],
  [/^\[Tool call (?:skipped|not run|not made)\b/, { kind: 'stopped', text: 'This call did not run, because the Turn stopped before it.' }],
  [/^(?:\[Tool call not completed: (?!your task was stopped)|Tool permission request failed: .*stream closed)/, { kind: 'stopped', text: 'This call did not run, because its question got no answer.' }],
  [/^\[Tool call result not in this copy\b/, { kind: 'stopped', text: 'This Session is a copy, and the result of this call came after the copy.' }],
  [/^\[(?:Tool|Agent) call\b/, { kind: 'stopped', text: 'This call stopped before its end. It can have run in part.' }],
];

const sentence = (text: string): string => /^[\s\S]*?[.!?](?=\s|$)/.exec(text.trim())?.[0] ?? text.trim();

export function toolErrorOf(output: string, byUser = false): ToolError {
  const text = output.replace(/^\s*<tool_use_error>([\s\S]*?)<\/tool_use_error>\s*$/, '$1').trim();
  if (text.startsWith("The user doesn't want to proceed with this tool use")) {
    if (text.includes('this call was stopped while running')) return { kind: 'stopped', text: 'You stopped this call while it ran. It can have run in part.' };
    const words = said.exec(text)?.[1]?.trim() ?? '';
    return { kind: 'refused', text: words === '' ? 'You refused this call.' : `You refused this call and said: ${words}` };
  }
  if (text.startsWith('The user said no to this tool call')) return { kind: 'refused', text: 'You refused this call.' };
  const cut = unfinished.find(([start]) => start.test(text))?.[1];
  if (cut !== undefined) return cut;
  if (byUser) return { kind: 'refused', text: answers[text] ?? `You refused this call and said: ${text}` };
  const auto = /^Permission for this action was denied by the Claude Code auto mode classifier\.\s*Reason:\s*([\s\S]*?)\.?\s*(?:If you have other tasks[\s\S]*)?$/.exec(text);
  if (auto !== null) return { kind: 'refused', text: `Auto mode refused this call: ${(auto[1] ?? '').replace(/^\[([^\]]*)\]\.?\s*/, '$1. ').replace(/[.\s]+$/, '')}.` };
  if (/^Permission to use \S+(?: with command [\s\S]*)? has been denied because Claude Code is running in don't ask mode\./.test(text)) return { kind: 'refused', text: "The mode don't ask refused this call, because no rule allows it." };
  if (/^Permission to use \S+(?: with command [\s\S]*)? has been denied\.?$/.test(text)) return { kind: 'refused', text: 'A deny rule in your settings refused this call.' };
  if (/^(?:File is (?:in a directory that is denied by|covered by an? \w+ deny rule in) your permission settings\b|\w+ denied access to domain:)/.test(text)) return { kind: 'refused', text };
  const check = /^Permission for this command was denied by a built-in Claude Code safety check, not by the user\.\s*([\s\S]*)$/.exec(text);
  if (check !== null) return { kind: 'refused', text: `A safety check of Claude Code refused this call. ${sentence(check[1] ?? '')}`.trim() };
  const hook = /^(?:PreToolUse:\S+ hook error|Execution stopped by PreToolUse hook)(?::\s*([\s\S]*))?$/.exec(text);
  if (hook !== null) return { kind: 'refused', text: `A hook refused this call${(hook[1] ?? '') === '' ? '.' : `: ${hookReason(hook[1] ?? '')}`}` };
  return { kind: 'error', text: text.startsWith('Agent terminated early') ? apiErrorText(text) : text.replace(/^Exit code \d+\s*\n/, '') };
}
