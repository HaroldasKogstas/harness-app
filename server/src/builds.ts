import fs from 'node:fs';
import path from 'node:path';
import { buildFolder, buildNumbers, readApplies, readBuildInfo, readCurrent, type BuildsList, type CurrentBuilds } from '@harness/protocol/builds';
import { changelogFile, changesBetween, readWhatsNewRecord, writeWhatsNewRecord, type WhatsNew } from '@harness/protocol/changelog';
import { readUpdate, type UpdateState } from '@harness/protocol/update';

const settleMs = 200;

function currentOf(dataDir: string): CurrentBuilds | null {
  try {
    return readCurrent(dataDir);
  } catch {
    return null;
  }
}

export function recordOlderUpdate(dataDir: string): void {
  const update = readUpdate(dataDir);
  const from = update.version;
  if (update.running !== true || update.step !== 'switch' || from?.number === undefined || readWhatsNewRecord(dataDir) !== null) return;
  try {
    const current = readCurrent(dataDir);
    if (current === null || readBuildInfo(buildFolder(dataDir, current.current)).commit === from.commit) return;
    writeWhatsNewRecord(dataDir, { from: { commit: from.commit, number: from.number }, build: current.current });
  } catch {}
}

function whatsNewOf(dataDir: string, current: CurrentBuilds | null, update: UpdateState): WhatsNew | null {
  const record = readWhatsNewRecord(dataDir);
  if (record?.build === undefined || current?.current !== record.build || update.running || update.last?.ok !== true) return null;
  try {
    const dir = buildFolder(dataDir, record.build);
    const version = readBuildInfo(dir).version;
    if (version === undefined) return null;
    const sections = changesBetween(fs.readFileSync(changelogFile(dir), 'utf8'), record.from.number, version);
    return sections.length === 0 ? null : { version, sections };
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
        ...(info.version === undefined ? {} : { version: info.version }),
        state: newest?.ok === false ? ('failed' as const) : ('good' as const),
        current: current?.current === number,
        lastGood: current?.lastGood === number,
      },
    ];
  });
  const update = readUpdate(dataDir);
  return { builds, last: applies.at(-1) ?? null, update, whatsNew: whatsNewOf(dataDir, current, update) };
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
