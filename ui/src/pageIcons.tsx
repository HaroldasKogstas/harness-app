import { DevicesGlyph } from './devices/icons.tsx';
import { Icon, type IconName } from './icons.tsx';

export const sessionPage = 'session';

const icons: Readonly<Record<string, IconName>> = {
  [sessionPage]: 'chats',
  'git.main': 'branch',
  'inbox.main': 'inbox',
  'search.main': 'search',
  'prompts.main': 'sent',
  'agents.main': 'bot',
  'fork-tree.main': 'tree',
  'stats.main': 'chart',
  'storage.main': 'disk',
  settings: 'gear',
};

export const pageOrder = Object.keys(icons);

export function PageIcon({ id, title, className = 'size-4' }: { id: string; title: string; className?: string }) {
  if (id === 'devices') return <DevicesGlyph className={className} />;
  const name = icons[id];
  return name === undefined ? <span aria-hidden="true" data-letter={title.slice(0, 1)} className={`grid place-items-center font-mono text-sm leading-none font-bold before:content-[attr(data-letter)] ${className}`} /> : <Icon name={name} className={className} />;
}
