import { spawn } from 'node:child_process';
import type { FolderChanges, FolderSize, FolderWalk, FolderWatch } from '@harness/extension-api';
import type { Command } from './registry/processes.ts';

export function watchFolders(helper: Command, watch: FolderWatch): FolderChanges {
  const child = spawn(helper.command, [...helper.args, '--watch'], { stdio: ['pipe', 'pipe', 'ignore'], windowsHide: true });
  const waiting: Array<(folders: string[] | null) => void> = [];
  let ended = false;
  let rest = '';
  let told: string[] = [];
  const end = (): void => {
    ended = true;
    for (const done of waiting.splice(0)) done(null);
  };
  child.once('error', end);
  child.once('close', end);
  child.stdin.on('error', () => {});
  child.stdout.setEncoding('utf8').on('data', (text: string) => {
    const lines = (rest + text).split('\n');
    rest = lines.pop() ?? '';
    for (const line of lines) {
      if (line !== '=done' && line !== '=dropped') {
        told.push(line);
        continue;
      }
      waiting.shift()?.(line === '=done' ? told : null);
      told = [];
    }
  });
  child.stdin.write([`most\t${watch.most}\n`, ...watch.skips.map((dir) => `skip\t${dir}\n`), ...watch.folders.map((dir) => `watch\t${dir}\n`)].join(''));
  return {
    take: () =>
      ended
        ? Promise.resolve(null)
        : new Promise((resolve) => {
            waiting.push(resolve);
            child.stdin.write('take\n');
          }),
    stop: () => void child.stdin.end(),
  };
}

export function walkFolders(helper: Command, walk: FolderWalk): Promise<FolderSize[]> {
  return new Promise((resolve, reject) => {
    const child = spawn(helper.command, [...helper.args, ...(walk.background ? ['--background'] : [])], { stdio: ['pipe', 'pipe', 'pipe'], windowsHide: true });
    const output: string[] = [];
    let errors = '';
    child.stdout.setEncoding('utf8').on('data', (text: string) => output.push(text));
    child.stderr.setEncoding('utf8').on('data', (text: string) => (errors += text));
    child.stdin.on('error', () => {});
    child.once('error', reject);
    child.once('close', (code) => {
      if (code !== 0) {
        reject(new Error(`The folder size helper ended with code ${code}: ${errors.trim()}`));
        return;
      }
      const lines = output.join('').split('\n').filter((line) => line !== '');
      resolve(lines.map((line) => ({ path: line.slice(line.indexOf('\t') + 1), size: Number(line.slice(0, line.indexOf('\t'))) })));
    });
    child.stdin.end([...walk.skips.map((dir) => `skip\t${dir}\n`), ...walk.folders.map((dir) => `folder\t${dir}\n`), ...walk.walks.map((dir) => `walk\t${dir}\n`)].join(''));
  });
}
