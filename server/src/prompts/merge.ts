import type { PromptPlace, PromptRecord } from '@harness/extension-api';
import { draftText, type DraftPart } from '@harness/protocol/draft';
import type { CliPrompt } from '../history/cli-history.ts';
import type { PromptText } from '../search/prompt-rows.ts';

export type PromptTab = { open: boolean; folder: string | null; closedAt: number | null };

export type PromptSources = {
  texts: readonly PromptText[];
  times: ReadonlyArray<{ uuid: string; sessionId: string; time: number | null }>;
  sent: ReadonlyArray<{ sessionId: string; uuid: string; time: number; parts: readonly DraftPart[] }>;
  cli: readonly CliPrompt[];
  kept: ReadonlyArray<{ id: string; owner: string | null; project: string; sessionId: string | null; time: number; parts: readonly DraftPart[] }>;
  drafts: ReadonlyArray<{ owner: string; parts: readonly DraftPart[]; savedAt: number | null }>;
  stashes: ReadonlyArray<{ owner: string; parts: readonly DraftPart[] }>;
  projects: ReadonlyMap<string, string | null>;
  recorded: ReadonlyMap<string, string>;
  newest(sessionId: string): string | undefined;
  hidden(sessionId: string): boolean;
  tabs: ReadonlyMap<string, PromptTab>;
};

const placeRank: Record<PromptPlace, number> = { tab: 0, session: 1, 'closed-tab': 2, stash: 3, kept: 4, sent: 5 };

export const normalText = (text: string): string => text.replace(/\s+/g, ' ').trim();

export const isBareCommand = (text: string): boolean => /^\/\S+$/.test(text.trim());

const reminders = /\s*<(system-reminder|side-sessions-event)>[\s\S]*?<\/\1>\s*/g;

export const withoutReminders = (text: string): string => (/<(?:system-reminder|side-sessions-event)>/.test(text) ? text.replace(reminders, '\n').trim() : text);

export function mergePrompts(sources: PromptSources): PromptRecord[] {
  const ownerOf = (sessionId: string): string => (sources.projects.has(sessionId) ? sessionId : (sources.newest(sessionId) ?? sessionId));
  const projectOf = (sessionId: string | null): string | null => (sessionId === null ? null : (sources.projects.get(sessionId) ?? sources.recorded.get(sessionId) ?? null));
  const timeOf = new Map<string, number>();
  const anyTime = new Map<string, number>();
  for (const row of sources.times) {
    if (row.time === null) continue;
    const uuid = row.uuid.replace(/^command:/, '');
    timeOf.set(`${row.sessionId} ${uuid}`, row.time);
    anyTime.set(uuid, row.time);
  }
  const timed = (text: PromptText): boolean => timeOf.has(`${text.session} ${text.uuid}`);
  const chosen = new Map<string, PromptText>();
  for (const found of sources.texts) {
    const text = { ...found, text: withoutReminders(found.text) };
    if (sources.hidden(text.session) || text.text === '') continue;
    const known = chosen.get(text.uuid);
    if (known === undefined || (!timed(known) && timed(text))) chosen.set(text.uuid, text);
  }
  const sent: PromptRecord[] = [];
  const byUuid = new Map<string, PromptRecord>();
  const byText = new Map<string, Map<string, PromptRecord>>();
  const add = (record: PromptRecord): void => {
    sent.push(record);
    if (record.uuid !== null) byUuid.set(record.uuid, record);
    const session = record.sessionId ?? '';
    const texts = byText.get(session) ?? new Map<string, PromptRecord>();
    texts.set(normalText(record.text), record);
    byText.set(session, texts);
  };
  const matched = (sessionId: string | null, text: string, uuid: string | null): PromptRecord | undefined => (uuid === null ? undefined : byUuid.get(uuid)) ?? byText.get(sessionId ?? '')?.get(normalText(text));
  for (const text of chosen.values()) {
    const sessionId = ownerOf(text.session);
    add({ key: `sent:${text.session}:${text.uuid}`, place: 'sent', text: text.text, sessionId, uuid: text.uuid, project: projectOf(sessionId), time: timeOf.get(`${text.session} ${text.uuid}`) ?? anyTime.get(text.uuid) ?? null, first: false });
  }
  for (const row of sources.sent) {
    const text = draftText(row.parts);
    if (sources.hidden(row.sessionId) || text.trim() === '') continue;
    const sessionId = ownerOf(row.sessionId);
    const known = matched(sessionId, text, row.uuid);
    if (known !== undefined) known.time ??= row.time;
    else add({ key: `harness:${row.sessionId}:${row.uuid}`, place: 'sent', text, sessionId, uuid: row.uuid, project: projectOf(sessionId), time: row.time, first: false });
  }
  sources.cli.forEach((prompt, index) => {
    const text = draftText(prompt.parts);
    if ((prompt.sessionId !== null && sources.hidden(prompt.sessionId)) || text.trim() === '') return;
    const sessionId = prompt.sessionId === null ? null : ownerOf(prompt.sessionId);
    const known = matched(sessionId, text, null);
    if (known !== undefined) known.time ??= prompt.time;
    else add({ key: `cli:${index}`, place: 'sent', text, sessionId, uuid: null, project: projectOf(sessionId) ?? prompt.project, time: prompt.time, first: false });
  });
  const firstOf = new Map<string, PromptRecord>();
  for (const record of sent) {
    if (record.sessionId === null || record.time === null || isBareCommand(record.text)) continue;
    const known = firstOf.get(record.sessionId);
    if (known === undefined || (known.time ?? Infinity) > record.time) firstOf.set(record.sessionId, record);
  }
  for (const record of firstOf.values()) record.first = true;
  const sentAt = new Map<string, number>();
  for (const record of sent) {
    const text = record.text.trim();
    sentAt.set(text, Math.max(sentAt.get(text) ?? -Infinity, record.time ?? Infinity));
  }
  const wasSent = (record: PromptRecord): boolean => {
    const at = sentAt.get(record.text.trim());
    return at !== undefined && (record.time === null || at >= record.time);
  };
  const placeOf = (owner: string): Pick<PromptRecord, 'place' | 'sessionId' | 'project' | 'time'> => {
    if (owner.startsWith('tab:')) {
      const tab = sources.tabs.get(owner.slice('tab:'.length));
      return { place: tab?.open === true ? 'tab' : 'closed-tab', sessionId: null, project: tab?.folder ?? null, time: tab?.closedAt ?? null };
    }
    const sessionId = ownerOf(owner);
    return { place: 'session', sessionId, project: projectOf(sessionId), time: null };
  };
  const unsent: PromptRecord[] = [
    ...sources.drafts.map((draft): PromptRecord => {
      const place = placeOf(draft.owner);
      return { key: `draft:${draft.owner}`, text: draftText(draft.parts), uuid: null, first: false, ...place, time: draft.savedAt ?? place.time };
    }),
    ...sources.stashes.map((stash): PromptRecord => ({ key: `stash:${stash.owner}`, text: draftText(stash.parts), uuid: null, first: false, ...placeOf(stash.owner), place: 'stash', time: null })),
    ...sources.kept.map((row): PromptRecord => {
      const sessionId = row.sessionId === null ? null : ownerOf(row.sessionId);
      return { key: `kept:${row.owner ?? row.id}`, place: 'kept', text: draftText(row.parts), sessionId, uuid: null, project: projectOf(sessionId) ?? row.project, time: row.time, first: false };
    }),
  ];
  const drafts = new Map<string, PromptRecord>();
  for (const record of unsent) {
    const text = normalText(record.text);
    if (text === '' || wasSent(record)) continue;
    const known = drafts.get(text);
    if (known === undefined) {
      drafts.set(text, record);
      continue;
    }
    const kept = placeRank[record.place] < placeRank[known.place] ? record : known;
    const times = [known.time, record.time].filter((time): time is number => time !== null);
    drafts.set(text, { ...kept, time: times.length === 0 ? null : Math.max(...times) });
  }
  return [...sent, ...drafts.values()];
}
