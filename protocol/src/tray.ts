import type { TaskbarLook } from './settings.ts';

export type TrayState = { running: number; needs: number; needing: Array<{ sessionId: string; name: string }>; muted?: boolean; unread?: number; animation?: TaskbarLook };

export type TaskbarBadge = { kind: 'needs' | 'count'; label: string; description: string } | null;

export const emptyTray: TrayState = { running: 0, needs: 0, needing: [] };

export const trayListed = 5;

export function trayTooltip(state: TrayState): string {
  const parts = [...(state.running > 0 ? [`${state.running} running`] : []), ...(state.needs > 0 ? [`${state.needs} ${state.needs === 1 ? 'needs' : 'need'} you`] : [])];
  return parts.length === 0 ? 'Harness' : `Harness: ${parts.join(', ')}`;
}

export function trayDot(state: TrayState): 'needs' | 'running' | null {
  return state.needs > 0 ? 'needs' : state.running > 0 ? 'running' : null;
}

export function taskbarBadge(state: TrayState): TaskbarBadge {
  if (state.needs > 0) return { kind: 'needs', label: '!', description: `${state.needs} ${state.needs === 1 ? 'needs' : 'need'} you` };
  const unread = state.unread ?? 0;
  return unread > 0 ? { kind: 'count', label: unread > 9 ? '9+' : String(unread), description: `${unread} unread` } : null;
}
