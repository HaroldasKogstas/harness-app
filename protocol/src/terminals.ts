import { z } from 'zod';
import type { Shell } from './settings.ts';

export type TerminalView = { id: string; sessionId: string; shell: Shell | 'cli'; folder: string; name: string; code: number | null; asleep: boolean; link?: string; line?: string };

export const DialogKind = z.enum(['login', 'logout', 'mcp-login', 'plugin', 'permissions', 'hooks', 'memory', 'skills', 'auto-mode-setup', 'config']);

export type DialogKind = z.infer<typeof DialogKind>;

export const settingsOwner = 'settings';

export type TerminalsState = { terminals: TerminalView[]; open: string[]; height: number | null; fill: boolean; windowsEnd?: true };

export const shellNames: Record<Shell, string> = { powershell: 'Windows PowerShell', 'git-bash': 'Git Bash', cmd: 'Command Prompt' };

export const emptyTerminals: TerminalsState = { terminals: [], open: [], height: null, fill: false };
