export type RemoteControlState = 'connecting' | 'connected' | 'reconnecting' | 'failed';

export type RemoteControlView = { state: RemoteControlState; url: string | null; name: string | null; detail: string | null };

export const remoteControlOn = (view: RemoteControlView | undefined): boolean => view !== undefined && view.state !== 'failed';

export function remoteControlText(view: RemoteControlView): string {
  if (view.state === 'connecting') return 'Remote Control connects…';
  if (view.state === 'reconnecting') return `Remote Control connects again${view.detail === null ? '' : `: ${view.detail}`}…`;
  if (view.state === 'failed') return `Remote Control lost the connection${view.detail === null ? '' : `: ${view.detail}`}. Type /rc to connect again.`;
  return `Remote Control is on${view.url === null ? '' : `: ${view.url}`}`;
}
