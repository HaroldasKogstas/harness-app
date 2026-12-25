import { ownGroups, ownTexts } from '@harness/protocol/own-view';
import { syncGroups, syncTexts } from '@harness/protocol/settings-sync';
import { kindDefault, shareClasses, shareNames, sharesFor, type DeviceKind, type ShareClass, type Shares } from '@harness/protocol/devices';

export const shareTexts: Record<ShareClass, { name: string; line: string }> = {
  sessions: { name: shareNames.sessions, line: 'See the Sessions, the Projects, and the chats. A remote window needs it.' },
  control: { name: shareNames.control, line: 'Send Prompts and answers, and start, stop, rename, fork, and delete Sessions. This is full access: an agent here can read each file and run each command.' },
  terminal: { name: shareNames.terminal, line: 'Open Terminal Tabs and run shell commands directly. A PC can also turn on Admin mode, and Windows asks on this screen.' },
  git: { name: shareNames.git, line: 'Use the Git page. This can change the files of the Projects: checkout, pull, and discard.' },
  files: { name: shareNames.files, line: 'See file and picture previews, and attach files.' },
  search: { name: shareNames.search, line: 'Search the Sessions.' },
  stats: { name: shareNames.stats, line: 'See the usage, the limits, and the Stats page.' },
  settings: { name: shareNames.settings, line: 'Read and change the settings.' },
  prompts: { name: shareNames.prompts, line: 'Get the Drafts and the Prompt history for Arrow Up.' },
  plugins: { name: shareNames.plugins, line: 'See and use the plugins, skills, MCP servers, and commands.' },
  devices: { name: shareNames.devices, line: 'Approve, remove, and rename Devices. Off for a phone until you turn it on.' },
  agents: { name: shareNames.agents, line: 'Agents on that Device can read, prompt, and start Sessions here. With Terminal on too, they can run administrator commands here while Admin mode is on. It must be on in a Session on each of the two PCs.' },
};

export { kindDefault };

export const globalShare = (shares: Shares, share: ShareClass): boolean => shares[share] ?? true;

export const deviceShare = (global: Shares, own: Shares | null, kind: DeviceKind, share: ShareClass): boolean => sharesFor(kind, global, own)[share];

export function changedShares(global: Shares, own: Shares | null, kind: DeviceKind, share: ShareClass, on: boolean): Shares | null {
  const next: Shares = { ...own };
  if (on === (globalShare(global, share) && kindDefault(share, kind))) delete next[share];
  else next[share] = on;
  return Object.keys(next).length === 0 ? null : next;
}

export const offShares = (global: Shares, own: Shares | null, kind: DeviceKind): ShareClass[] => shareClasses.filter((share) => !deviceShare(global, own, kind, share));

export const differing = (own: Shares | null): ShareClass[] => shareClasses.filter((share) => own?.[share] !== undefined);

export const deviceParts = {
  others: 'With my other Devices',
  shares: 'What my other Devices can do on this PC',
  one: 'For one Device only',
  sync: 'Same on all PCs',
  own: 'Own view of each Device',
  copy: 'Copy settings from another PC',
} as const;

export const deviceSettingNames: readonly string[] = [
  'Device link',
  'Device name',
  'Device icon',
  'Arrow Up shows the Prompts of my other Devices',
  'Alerts from the other Devices',
  'Agents on this PC can use my other PCs',
  ...Object.values(deviceParts),
  ...syncGroups.map((group) => syncTexts[group].name),
  ...ownGroups.map((group) => ownTexts[group].name),
  ...shareClasses.map((share) => shareTexts[share].name),
];

export const deviceSettingWords: Readonly<Record<string, string>> = {
  [deviceParts.shares]: 'share shares access',
  [deviceParts.one]: 'share shares access',
  [deviceParts.sync]: 'sync',
  [deviceParts.copy]: 'import',
  'Device icon': 'color',
  'Arrow Up shows the Prompts of my other Devices': 'history drafts',
};
