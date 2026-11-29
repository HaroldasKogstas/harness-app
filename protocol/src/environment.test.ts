import { describe, expect, test } from 'vitest';
import { childEnvironment } from './environment.ts';

describe('childEnvironment', () => {
  const fresh = {
    Path: 'C:\\Windows',
    CLAUDE_CODE_ENTRYPOINT: 'claude-desktop',
    claudecode: '1',
    CLAUDE_CODE_SESSION_ID: 's',
    CLAUDE_CODE_HOST_SESSION_ID: 'h',
    CLAUDE_CODE_MESSAGING_SOCKET: 'sock',
    CLAUDE_CODE_MESSAGING_TOKEN: 't',
    ANTHROPIC_API_KEY: 'k',
    ANTHROPIC_AUTH_TOKEN: 'a',
    CLAUDE_CODE_OAUTH_TOKEN: 'o',
  };

  test('removes the variables of a parent Claude Code process and the token variables', () => {
    expect(childEnvironment(fresh, { claudeFolder: 'C:\\Users\\me\\.claude', defaultClaudeFolder: 'C:\\Users\\me\\.claude', named: {} })).toEqual({
      Path: 'C:\\Windows',
    });
  });

  test('adds the named variables after the clean, but never a token variable', () => {
    const env = childEnvironment(fresh, {
      claudeFolder: 'C:\\Users\\me\\.claude',
      defaultClaudeFolder: 'C:\\Users\\me\\.claude',
      named: { CLAUDE_CODE_ENTRYPOINT: 'sdk-ts', ANTHROPIC_API_KEY: 'k2', CLAUDE_CODE_EMIT_SESSION_STATE_EVENTS: '1' },
    });

    expect(env).toEqual({ Path: 'C:\\Windows', CLAUDE_CODE_ENTRYPOINT: 'sdk-ts', CLAUDE_CODE_EMIT_SESSION_STATE_EVENTS: '1' });
  });

  test('sets CLAUDE_CONFIG_DIR only when the Claude folder is not the default one', () => {
    const options = { defaultClaudeFolder: 'C:\\Users\\me\\.claude', named: {} };

    expect(childEnvironment({}, { ...options, claudeFolder: 'C:\\Users\\Me\\.Claude' })).toEqual({});
    expect(childEnvironment({}, { ...options, claudeFolder: 'D:\\test\\claude' })).toEqual({ CLAUDE_CONFIG_DIR: 'D:\\test\\claude' });
  });

  test('never passes on a CLAUDE_CONFIG_DIR of the parent, so a variable that a Fork or a rename sets for a moment never reaches another child', () => {
    const options = { defaultClaudeFolder: 'C:\\Users\\me\\.claude', named: {} };

    expect(childEnvironment({ CLAUDE_CONFIG_DIR: 'C:\\Users\\me\\.claude' }, { ...options, claudeFolder: 'C:\\Users\\me\\.claude' })).toEqual({});
    expect(childEnvironment({ claude_config_dir: 'D:\\other' }, { ...options, claudeFolder: 'D:\\test\\claude' })).toEqual({ CLAUDE_CONFIG_DIR: 'D:\\test\\claude' });
  });
});
