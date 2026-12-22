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

test('an error shows its text with no tag and with no exit code, because the row shows the code', () => {
  expect(toolErrorOf('<tool_use_error>File has not been read yet.</tool_use_error>')).toEqual({ kind: 'error', text: 'File has not been read yet.' });
  expect(toolErrorOf('Exit code 2\nls: no such file')).toEqual({ kind: 'error', text: 'ls: no such file' });
  expect(toolErrorOf('Exit code 1')).toEqual({ kind: 'error', text: 'Exit code 1' });
});
