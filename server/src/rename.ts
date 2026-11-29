import { renameSession } from '@anthropic-ai/claude-agent-sdk';
import type { ListedSession } from '@harness/protocol/sessions';
import { withClaudeFolder } from './fork.ts';

export type Renames = { rename(sessionId: string, name: string, folder?: string): Promise<void> };

export function createRenames(options: { claudeFolder: string; sessions: { list(): readonly ListedSession[]; get(sessionId: string): ListedSession | undefined } }): Renames {
  return {
    async rename(sessionId, name, folder) {
      const title = name.trim();
      if (title === '') throw new Error('The name is empty.');
      const listed = folder === undefined ? options.sessions.get(sessionId) : undefined;
      if (folder === undefined && listed === undefined) throw new Error(`The Session ${sessionId} is not in the Session list.`);
      const dir = folder ?? listed?.folder ?? listed?.project?.path;
      await withClaudeFolder(options.claudeFolder, () => renameSession(sessionId, title, dir == null ? undefined : { dir }));
    },
  };
}
