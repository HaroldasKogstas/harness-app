export const scrollBars = ['shown', 'hover', 'hidden'] as const;

export type ScrollBar = (typeof scrollBars)[number];

export const scrollBarNames: Record<ScrollBar, string> = { shown: 'Shown', hover: 'While you use it', hidden: 'Hidden' };

export const scrollSections = {
  sidebar: 'Sidebar',
  chat: 'Chat',
  prompt: 'Prompt box',
  pane: 'Side pane of the chat',
  terminal: 'Terminal',
  git: 'Git page',
  inbox: 'Inbox',
  search: 'Search',
  prompts: 'Prompts',
  stats: 'Stats',
  storage: 'Storage',
  agents: 'Agents',
  'fork-tree': 'Fork tree',
  devices: 'Devices',
  settings: 'Settings',
} as const;

export type ScrollSection = keyof typeof scrollSections;

export type ScrollBars = Readonly<Record<string, ScrollBar>>;

export const standardBar: ScrollBar = 'hover';

const standard = (section: string): ScrollBar => (section === 'sidebar' ? 'hidden' : standardBar);

export const scrollBarOf = (bars: ScrollBars, section: string): ScrollBar => bars[section] ?? standard(section);

export function withScrollBar(bars: ScrollBars, section: string, bar: ScrollBar): ScrollBars {
  const rest = Object.fromEntries(Object.entries(bars).filter(([name]) => name !== section));
  return bar === standard(section) ? rest : { ...rest, [section]: bar };
}
