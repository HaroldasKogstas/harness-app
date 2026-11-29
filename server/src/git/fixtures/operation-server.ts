import { loadConfig } from '@harness/protocol/config';
import { readToken } from '@harness/protocol/pipe-client';
import { hostOperations } from '../../host-link.ts';
import { migrations } from '../../migrations.ts';
import { openSideStore } from '../../side-store.ts';
import { createOperations } from '../operations.ts';

const [dataDir = '', storeDir = '', folder = '', ...args] = process.argv.slice(2);
const config = loadConfig({ HARNESS_DATA_DIR: dataDir });
const store = openSideStore(storeDir, migrations);
const operations = createOperations({ db: store.db, host: hostOperations(config.pipeName, await readToken(config.tokenFile)) });
operations.subscribeOperations((list) => {
  const view = list[0];
  if (view?.state !== 'running' || !view.output.includes('one')) return;
  process.stdout.write(`${JSON.stringify({ id: view.id, survives: view.survives })}\n`);
  process.exit(0);
});
void operations.run({ folder, kind: 'test', title: 'Slow', steps: [{ args }], network: false });
