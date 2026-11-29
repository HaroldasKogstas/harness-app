import path from 'node:path';
import { loadConfig } from '@harness/protocol/config';
import { readToken } from '@harness/protocol/pipe-client';
import { createGrants } from '../../server/src/grants.ts';
import { hostSpawner } from '../../server/src/host-link.ts';
import { migrations } from '../../server/src/migrations.ts';
import { createSentPrompts } from '../../server/src/sent-prompts.ts';
import { createSession } from '../../server/src/session.ts';
import { openSideStore } from '../../server/src/side-store.ts';
import { sessionHooks } from './session-fakes.ts';

const config = loadConfig(process.env);
const token = await readToken(config.tokenFile);
const store = openSideStore(path.join(config.dataDir, 'driver'), migrations);
const session = createSession({
    ...sessionHooks(),
  enginePath: process.argv[2] ?? '',
  cwd: process.argv[3] ?? process.cwd(),
  sentPrompts: createSentPrompts(store.db),
  grants: createGrants(store.db),
  spawn: hostSpawner(config.pipeName, token),
  ...(process.env.HARNESS_DRIVER_MODEL === undefined ? {} : { launch: { model: process.env.HARNESS_DRIVER_MODEL } }),
});
const report = (event: string, data: Record<string, unknown> = {}): boolean => process.stdout.write(`${JSON.stringify({ event, ...data })}\n`);
session.subscribe(() => report('view', { state: session.view().state, waits: session.view().waits.length, kinds: session.view().waits.map((wait) => wait.kind) }));
session.onLive(() => report('live', { now: session.live()?.now ?? null }));
session.send([{ kind: 'text', text: process.argv[4] ?? 'Hello' }]);
report('sent', { sessionId: session.id });
