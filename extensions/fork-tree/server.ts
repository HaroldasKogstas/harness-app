import { defineServer, plainMarkdown, type ListedSession, type SessionModel } from '@harness/extension-api';
import { Filters, shared, type Row } from './shared.ts';

const page = 'fork-tree.main';
const pointLength = 120;
export const settleMs = 1000;

function promptAt(model: SessionModel, point: string): string | null {
  const byId = new Map(model.lines.map((line) => [line.uuid, line]));
  for (let line = byId.get(point); line !== undefined; line = line.parent === null ? undefined : byId.get(line.parent)) {
    if (line.kind !== 'prompt') continue;
    const text = typeof line.content === 'string' ? line.content : (line.content ?? []).flatMap((block) => (block.type === 'text' && typeof block.text === 'string' ? [block.text] : [])).join(' ');
    const flat = plainMarkdown(text).replace(/\s+/g, ' ').trim();
    return flat.length > pointLength ? `${flat.slice(0, pointLength - 1)}…` : flat;
  }
  return null;
}

export default defineServer(shared, (api) => {
  const { sessions, transcripts, pageStates } = api.core;
  const points = new Map<string, string | null>();
  let timer: ReturnType<typeof setTimeout> | undefined;
  sessions.subscribe(() => {
    if (timer !== undefined) return;
    timer = setTimeout(() => {
      timer = undefined;
      api.changed('rows');
    }, settleMs);
    timer.unref();
  });

  async function readPoints(listed: readonly ListedSession[], byId: ReadonlyMap<string, ListedSession>): Promise<void> {
    const wanted = new Map<string, Set<string>>();
    for (const session of listed) {
      const link = session.link;
      if (link?.kind !== 'fork' || link.forkPoint === null || points.has(`${link.source}:${link.forkPoint}`) || !byId.has(link.source)) continue;
      wanted.set(link.source, (wanted.get(link.source) ?? new Set()).add(link.forkPoint));
    }
    for (const [source, wantedPoints] of wanted) {
      const model = await transcripts.readSession(byId.get(source)?.file ?? '').catch((error: unknown) => {
        api.log?.('fork-point-unread', { source, error: String(error) });
        return null;
      });
      if (model === null) continue;
      for (const point of wantedPoints) points.set(`${source}:${point}`, promptAt(model, point));
    }
  }

  return {
    data: {
      rows: async (): Promise<Row[]> => {
        const listed = sessions.list();
        const byId = new Map(listed.map((session) => [session.sessionId, session]));
        await readPoints(listed, byId);
        return listed.map((session) => {
          const link = session.link;
          const missing = (sessionId: string) => (byId.has(sessionId) ? null : session.imported != null ? ('not-here' as const) : ('deleted' as const));
          return {
            sessionId: session.sessionId,
            name: session.name,
            project: session.project === null ? null : { path: session.project.path, name: session.project.name },
            lastActivity: session.lastActivity,
            link:
              link === null
                ? null
                : link.kind === 'fork'
                  ? { kind: 'fork', source: link.source, point: link.forkPoint === null ? null : (points.get(`${link.source}:${link.forkPoint}`) ?? null), missing: missing(link.source) }
                  : { kind: 'child', parent: link.parent, missing: missing(link.parent) },
          };
        });
      },
      last: async () => {
        const parsed = Filters.safeParse(await pageStates.get(page));
        return parsed.success ? parsed.data : null;
      },
    },
    actions: {
      remember: async (filters) => {
        await pageStates.set(page, filters);
        api.changed('last');
        return {};
      },
    },
  };
});
