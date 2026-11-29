import { parentPort } from 'node:worker_threads';

parentPort?.postMessage({ type: 'total', total: 3 });
throw new Error('A made-up fill failure.');
