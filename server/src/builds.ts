import fs from 'node:fs';
import path from 'node:path';
import { buildFolder, buildNumbers, readApplies, readBuildInfo, readCurrent, type BuildsList, type CurrentBuilds } from '@harness/protocol/builds';
import { readUpdate } from '@harness/protocol/update';

const settleMs = 200;

function currentOf(dataDir: string): CurrentBuilds | null {
  try {
    return readCurrent(dataDir);
  } catch {
    return null;
  }
}

export function readBuilds(dataDir: string): BuildsList {
  const current = currentOf(dataDir);
  const applies = readApplies(dataDir);
  const builds = buildNumbers(dataDir).flatMap((number) => {
    let info;
    try {
      info = readBuildInfo(buildFolder(dataDir, number));
    } catch {
      return [];
    }
    const newest = applies.findLast((result) => result.build === number);
    return [
      {
        number,
        time: info.time,
        branch: info.branch,
        commit: info.commit,
        uncommitted: info.uncommitted,
        state: newest?.ok === false ? ('failed' as const) : ('good' as const),
        current: current?.current === number,
        lastGood: current?.lastGood === number,
      },
    ];
  });
  return { builds, last: applies.at(-1) ?? null, update: readUpdate(dataDir) };
}

export function watchBuilds(dataDir: string, onChange: () => void): () => void {
  let timer: NodeJS.Timeout | undefined;
  let watcher: fs.FSWatcher;
  try {
    watcher = fs.watch(path.join(dataDir, 'builds'), () => {
      clearTimeout(timer);
      timer = setTimeout(onChange, settleMs);
    });
  } catch {
    return () => {};
  }
  watcher.on('error', () => {});
  return () => {
    clearTimeout(timer);
    watcher.close();
  };
}
