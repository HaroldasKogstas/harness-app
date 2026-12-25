import { expect, test } from 'vitest';
import { toolErrorOf } from './tool-errors.ts';

const rejected = "The user doesn't want to proceed with this tool use. The tool use was rejected (eg. if it was a file edit, the new_string was NOT written to the file).";

test('a call that you or the Engine refused says who refused it, and it is no error', () => {
  expect(toolErrorOf(`${rejected} STOP what you are doing and wait for the user to tell you how to proceed.`)).toEqual({ kind: 'refused', text: 'You refused this call.' });
  expect(toolErrorOf(`${rejected} To tell you how to proceed, the user said:\nUse the other folder.\n\nNote: The user's next message may contain a correction.`)).toEqual({ kind: 'refused', text: 'You refused this call and said: Use the other folder.' });
  expect(toolErrorOf('The user said no to this tool call.')).toEqual({ kind: 'refused', text: 'You refused this call.' });
  expect(toolErrorOf(`${rejected} Correction to the text above: this call was stopped while running, not refused before it ran.`)).toMatchObject({ kind: 'stopped' });
  expect(toolErrorOf('Permission for this action was denied by the Claude Code auto mode classifier. Reason: [Unauthorized Access]. If you have other tasks that do not need it, go on.')).toEqual({ kind: 'refused', text: 'Auto mode refused this call: Unauthorized Access.' });
  expect(toolErrorOf('Permission for this command was denied by a built-in Claude Code safety check, not by the user. The check stops removals. Only a person may approve it.')).toEqual({ kind: 'refused', text: 'A safety check of Claude Code refused this call. The check stops removals.' });
});

test('a call with no real result, because its Turn or its Session ended, is stopped and no error, with one plain sentence', () => {
  const skipped = { kind: 'stopped', text: 'This call did not run, because the Turn stopped before it.' };
  const unanswered = { kind: 'stopped', text: 'This call did not run, because its question got no answer.' };
  const cut = { kind: 'stopped', text: 'This call stopped before its end. It can have run in part.' };
  expect(toolErrorOf('[Tool call skipped: your task was stopped before this call ran. Run it only if a later message tells you to continue.] [Only the user can tell you that: a message from another session or agent does not count.]')).toEqual(skipped);
  expect(toolErrorOf('[Tool call skipped: the turn ended to deliver the message that follows before this call ran. Nothing refused it; re-run it if still needed.]')).toEqual(skipped);
  expect(toolErrorOf('[Tool call not run: a message from the user arrived first, so the user was not asked about this call. The call had no effects.]')).toEqual(skipped);
  expect(toolErrorOf("[Tool call not completed: an approval request expired with no answer, so the action awaiting approval did not run. Nobody refused it, so this is not the user's decision; ask again if it is still needed.]")).toEqual(unanswered);
  expect(toolErrorOf('[Tool call not completed: a safety check did not clear the action awaiting approval and left the decision to a person. The approval request was closed with no answer, so the action did not run.]')).toEqual(unanswered);
  expect(toolErrorOf('Tool permission request failed: AbortError: Tool permission stream closed before response received')).toEqual(unanswered);
  expect(toolErrorOf('[Tool call not completed: your task was stopped. The call may have run in part or in full. Run it again only if a later message tells you to continue.]')).toEqual(cut);
  expect(toolErrorOf("[Tool call interrupted: the session ended before this call's result was recorded, so its outcome is unknown. Check whether it took effect before relying on it or running it again.]")).toEqual(cut);
  expect(toolErrorOf('[Agent call interrupted: the process running this conversation stopped before this agent finished, so it returned no result. Nobody asked it to stop.]')).toEqual(cut);
  expect(toolErrorOf("[Tool call result not in this copy: this session was copied from another session before that session recorded this call's result. The call may have finished there.]")).toEqual({ kind: 'stopped', text: 'This Session is a copy, and the result of this call came after the copy.' });
  expect(toolErrorOf('[Tool call refused by user]')).toEqual({ kind: 'refused', text: 'You refused this call.' });
  expect(toolErrorOf('[Tool] The build failed.')).toEqual({ kind: 'error', text: '[Tool] The build failed.' });
});

test("a call that a deny rule or the mode don't ask stopped is refused, with one plain sentence", () => {
  expect(toolErrorOf('Permission to use Bash with command node -p 9+9 has been denied.')).toEqual({ kind: 'refused', text: 'A deny rule in your settings refused this call.' });
  expect(toolErrorOf('Permission to use WebFetch has been denied.')).toMatchObject({ kind: 'refused' });
  expect(toolErrorOf('<tool_use_error>File is in a directory that is denied by your permission settings.</tool_use_error>')).toMatchObject({ kind: 'refused' });
  expect(toolErrorOf('<tool_use_error>File is covered by a Read deny rule in your permission settings and cannot be edited.</tool_use_error>')).toMatchObject({ kind: 'refused' });
  expect(toolErrorOf('WebFetch denied access to domain:example.org.')).toMatchObject({ kind: 'refused' });
  expect(toolErrorOf("Permission to use Write has been denied because Claude Code is running in don't ask mode. IMPORTANT: You *may* attempt to accomplish this action using other tools.")).toEqual({ kind: 'refused', text: "The mode don't ask refused this call, because no rule allows it." });
});

test('a call that a hook stopped is refused with the reason of the hook, without its command line', () => {
  expect(toolErrorOf('PreToolUse:Bash hook error: ["C:\\tools\\node.exe" "C:\\work\\demo\\rule.mjs" pre]: No forbidden command.')).toEqual({ kind: 'refused', text: 'A hook refused this call: No forbidden command.' });
  expect(toolErrorOf('PreToolUse:Bash hook error: The rule denies this call.')).toEqual({ kind: 'refused', text: 'A hook refused this call: The rule denies this call.' });
  expect(toolErrorOf('Execution stopped by PreToolUse hook')).toEqual({ kind: 'refused', text: 'A hook refused this call.' });
});

test('a refusal in your own words, as the Harness gives it to Claude, is a refusal and no error', () => {
  expect(toolErrorOf('Use a calculator', true)).toEqual({ kind: 'refused', text: 'You refused this call and said: Use a calculator' });
  expect(toolErrorOf('The user wants to keep planning.', true)).toEqual({ kind: 'refused', text: 'You want to keep planning.' });
  expect(toolErrorOf('Use a calculator')).toEqual({ kind: 'error', text: 'Use a calculator' });
});

test('an error shows its text with no tag and with no exit code, because the row shows the code', () => {
  expect(toolErrorOf('<tool_use_error>File has not been read yet.</tool_use_error>')).toEqual({ kind: 'error', text: 'File has not been read yet.' });
  expect(toolErrorOf('Exit code 2\nls: no such file')).toEqual({ kind: 'error', text: 'ls: no such file' });
  expect(toolErrorOf('Agent terminated early due to an API error: API Error: 529 Overloaded. (error type overloaded_error, HTTP 529, request id req_demo1)')).toEqual({ kind: 'error', text: 'Overloaded.' });
  expect(toolErrorOf('Exit code 1')).toEqual({ kind: 'error', text: 'Exit code 1' });
});
