import type { HookWords } from '@harness/extension-api';

type Raw = Readonly<Record<string, unknown>>;

const str = (value: unknown): string => (typeof value === 'string' ? value : '');

export const hookReason = (text: string): string => text.replace(/^Failed with non-blocking status code:\s*/, '').replace(/^\["[\s\S]*?\]:\s*/, '').trim();

export function hookWordsOf(attachment: Raw): HookWords | undefined {
  const name = str(attachment.hookName);
  const call = str(attachment.toolUseID);
  switch (attachment.type) {
    case 'hook_system_message': {
      const text = str(attachment.content).trim();
      return text === '' ? undefined : { kind: 'says', name, text, call };
    }
    case 'hook_non_blocking_error':
      return { kind: 'failed', name, text: hookReason(str(attachment.stderr) || str(attachment.stdout)), call };
    case 'hook_error_during_execution':
      return { kind: 'failed', name, text: hookReason(str(attachment.content)), call };
    case 'hook_cancelled':
      return attachment.timedOut === true ? { kind: 'late', name, text: '', call } : undefined;
    case 'hook_stopped_continuation':
      return { kind: 'ended', name, text: hookReason(str(attachment.message)), call };
    case 'hook_blocking_error': {
      if (attachment.hookEvent === 'PreToolUse') return undefined;
      const text = hookReason(str((attachment.blockingError as Raw | undefined)?.blockingError));
      return { kind: attachment.hookEvent === 'Stop' ? 'again' : 'objected', name, text, call };
    }
    default:
      return undefined;
  }
}
