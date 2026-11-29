import { spawn } from 'node:child_process';
import type { FolderSize, FolderWalk } from '@harness/extension-api';
import type { Command } from './registry/processes.ts';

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
