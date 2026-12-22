import type { Draft, DraftPart } from '@harness/protocol/draft';
import { argQuery, type ArgQuery } from './commandArgs.ts';
import { mentionQuery, type MentionQuery } from './MentionMenu.tsx';
import { menuQuery, type MenuCommand, type MenuQuery } from './SlashMenu.tsx';

type Ask = { kind: 'slash'; query: MenuQuery } | { kind: 'mention'; query: MentionQuery } | { kind: 'arg'; query: ArgQuery };

export type BoxMenu = Ask & { from: number; to: number; selected: number; touched: boolean; closed: boolean; all?: true };

export const allCommands: BoxMenu = { kind: 'slash', query: { mode: 'start', query: '', from: 0 }, from: 0, to: 0, selected: 0, touched: true, closed: false, all: true };

function asked(draft: Draft, commands: readonly MenuCommand[]): Ask | null {
  const slash = menuQuery(draft);
  if (slash !== null) return { kind: 'slash', query: slash };
  const mention = mentionQuery(draft);
  if (mention !== null) return { kind: 'mention', query: mention };
  const arg = argQuery(draft, commands);
  return arg === null ? null : { kind: 'arg', query: arg };
}

export function menuAfter(old: BoxMenu | null, draft: Draft, commands: readonly MenuCommand[], opens: boolean): BoxMenu | null {
  const ask = asked(draft, commands);
  if (ask === null) return null;
  const same = old !== null && old.all !== true && old.kind === ask.kind && old.from === ask.query.from;
  if (!opens && !same) return null;
  return { ...ask, from: ask.query.from, to: ask.kind === 'arg' ? ask.query.to : draft.cursor, selected: 0, touched: false, closed: same && old.closed };
}

export const menuHolds = (menu: BoxMenu, cursor: number): boolean => menu.all === true || (cursor <= menu.to && (menu.kind === 'arg' ? cursor >= menu.from : cursor > menu.from));

export function takesEnter(menu: BoxMenu): boolean {
  if (menu.touched) return true;
  if (menu.kind === 'arg') return menu.query.word !== '';
  return menu.query.query !== '' || (menu.kind === 'slash' && menu.query.mode !== 'word');
}
