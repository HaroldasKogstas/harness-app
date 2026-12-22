export type ToolError = { kind: 'refused' | 'stopped' | 'error'; text: string };

const said = /To tell you how to proceed, the user said:\s*([\s\S]*?)(?:\n\nNote: The user's next message|$)/;

const sentence = (text: string): string => /^[\s\S]*?[.!?](?=\s|$)/.exec(text.trim())?.[0] ?? text.trim();

export function toolErrorOf(output: string): ToolError {
  const text = output.replace(/^\s*<tool_use_error>([\s\S]*?)<\/tool_use_error>\s*$/, '$1').trim();
  if (text.startsWith("The user doesn't want to proceed with this tool use")) {
    if (text.includes('this call was stopped while running')) return { kind: 'stopped', text: 'You stopped this call while it ran. It can have run in part.' };
    const words = said.exec(text)?.[1]?.trim() ?? '';
    return { kind: 'refused', text: words === '' ? 'You refused this call.' : `You refused this call and said: ${words}` };
  }
  if (text.startsWith('The user said no to this tool call')) return { kind: 'refused', text: 'You refused this call.' };
  const auto = /^Permission for this action was denied by the Claude Code auto mode classifier\.\s*Reason:\s*([\s\S]*?)\.?\s*(?:If you have other tasks[\s\S]*)?$/.exec(text);
  if (auto !== null) return { kind: 'refused', text: `Auto mode refused this call: ${(auto[1] ?? '').replace(/^\[([^\]]*)\]\.?\s*/, '$1. ').replace(/[.\s]+$/, '')}.` };
  const check = /^Permission for this command was denied by a built-in Claude Code safety check, not by the user\.\s*([\s\S]*)$/.exec(text);
  if (check !== null) return { kind: 'refused', text: `A safety check of Claude Code refused this call. ${sentence(check[1] ?? '')}`.trim() };
  return { kind: 'error', text: text.replace(/^Exit code \d+\s*\n/, '') };
}
