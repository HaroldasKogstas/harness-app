import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, expect, test } from 'vitest';
import { checkImports } from './check-imports.ts';

let root: string;

beforeEach(() => {
  root = fs.mkdtempSync(path.join(os.tmpdir(), 'harness-imports-'));
});

afterEach(() => {
  fs.rmSync(root, { recursive: true, force: true });
});

function write(files: Record<string, string>): void {
  for (const [file, text] of Object.entries(files)) {
    fs.mkdirSync(path.dirname(path.join(root, file)), { recursive: true });
    fs.writeFileSync(path.join(root, file), text);
  }
}

test('passes a tree that follows the import rules', () => {
  write({
    'host/src/main.ts': "import fs from 'node:fs';\nimport { hostLine } from '@harness/protocol/pipe';\nimport { x } from './x.ts';",
    'server/src/main.ts': "import type { ServerMessage } from '@harness/protocol';\nexport { query } from '@anthropic-ai/claude-agent-sdk/core';",
    'ui/src/App.tsx': "import { useState } from 'react';\nimport {\n  emptySession,\n} from '@harness/protocol';",
    'extensions/search/ui.tsx': "import { page } from '@harness/extension-api';\nimport { schema } from './shared.ts';",
    'extensions/search/server.ts': "import { schema } from './shared.ts';",
  });

  expect(checkImports(root)).toEqual([]);
});

test('host imports only protocol', () => {
  write({
    'host/src/a.ts': "import { x } from '@harness/server';",
    'host/src/b.ts': "import { y } from '../../ui/src/y.ts';",
  });

  expect(checkImports(root)).toEqual([
    'host/src/a.ts imports @harness/server: host imports only protocol',
    'host/src/b.ts imports ../../ui/src/y.ts: host imports only protocol',
  ]);
});

test('host imports no npm package, and its tests import only vitest', () => {
  write({
    'host/src/a.ts': "import fs from 'node:fs';\nimport { query } from '@anthropic-ai/claude-agent-sdk';",
    'host/src/a.test.ts': "import { test } from 'vitest';\nimport { render } from '@testing-library/react';",
  });

  expect(checkImports(root)).toEqual([
    'host/src/a.test.ts imports @testing-library/react: host imports only protocol',
    'host/src/a.ts imports @anthropic-ai/claude-agent-sdk: host imports only protocol',
  ]);
});

test('UI code and server code never import each other', () => {
  write({
    'ui/src/a.tsx': "const s = await import('@harness/server');",
    'server/src/b.ts': "export * from '../../ui/src/c.tsx';",
    'extensions/search/ui.tsx': "import { data } from './server.ts';",
  });

  expect(checkImports(root)).toEqual([
    'extensions/search/ui.tsx imports ./server.ts: UI code and server code never import each other',
    'server/src/b.ts imports ../../ui/src/c.tsx: UI code and server code never import each other',
    'ui/src/a.tsx imports @harness/server: UI code and server code never import each other',
  ]);
});

test('an Extension file takes the half of the entry that imports it, and only shared.ts serves both halves', () => {
  write({
    'extensions/search/ui.tsx': "import { shared } from './shared.ts';\nimport { query } from './query.ts';\nimport { cut } from './text.ts';",
    'extensions/search/query.ts': "import { kinds } from './kinds.ts';\nimport { find } from './server.ts';",
    'extensions/search/server.ts': "import { shared } from './shared.ts';\nimport { rows } from './rows.ts';\nimport { cut } from './text.ts';",
    'extensions/search/rows.ts': "import { kinds } from './kinds.ts';\nimport { Results } from './ui.tsx';",
    'extensions/search/shared.ts': "import { kinds } from './kinds.ts';",
    'extensions/search/kinds.ts': '',
    'extensions/search/text.ts': '',
    'extensions/search/ui.test.tsx': "import ui from './ui.tsx';\nimport server from './server.ts';",
  });

  expect(checkImports(root)).toEqual([
    'extensions/search/query.ts imports ./server.ts: UI code and server code never import each other',
    'extensions/search/rows.ts imports ./ui.tsx: UI code and server code never import each other',
    'extensions/search/server.ts imports ./text.ts: UI code and server code never import each other',
    'extensions/search/ui.tsx imports ./text.ts: UI code and server code never import each other',
  ]);
});

test('a worker URL is an import', () => {
  write({
    'server/src/search/index.ts': "const worker = new Worker(new URL('./worker.ts', import.meta.url));",
    'ui/src/a.ts': "const worker = new Worker(new URL('../../server/src/worker.ts', import.meta.url));",
  });

  expect(checkImports(root)).toEqual(['ui/src/a.ts imports ../../server/src/worker.ts: UI code and server code never import each other']);
});

test('the core never imports an Extension', () => {
  write({ 'server/src/a.ts': "import { data } from '../../extensions/search/server.ts';" });

  expect(checkImports(root)).toEqual(['server/src/a.ts imports ../../extensions/search/server.ts: the core never imports an Extension']);
});

test('an Extension starts no process, but its tests may make a fixture', () => {
  write({
    'extensions/git/server.ts': "import { spawn } from 'node:child_process';",
    'extensions/git/server/log.ts': "import cp from 'child_process';",
    'extensions/git/server.test.ts': "import { execFileSync } from 'node:child_process';",
  });

  expect(checkImports(root)).toEqual([
    'extensions/git/server.ts imports node:child_process: an Extension starts no process: git goes through the repos service',
    'extensions/git/server/log.ts imports child_process: an Extension starts no process: git goes through the repos service',
  ]);
});

test('an Extension imports only extension-api and its own files', () => {
  write({
    'extensions/search/server.ts': "import { x } from '@harness/protocol';\nimport { y } from '../stats/shared.ts';",
  });

  expect(checkImports(root)).toEqual([
    'extensions/search/server.ts imports @harness/protocol: an Extension imports only extension-api and its own files',
    'extensions/search/server.ts imports ../stats/shared.ts: an Extension imports only extension-api and its own files',
  ]);
});
