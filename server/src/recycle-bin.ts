import { spawn } from 'node:child_process';
import { z } from 'zod';

const BinResult = z.discriminatedUnion('result', [
  z.object({ path: z.string(), result: z.literal('recycled') }),
  z.object({ path: z.string(), result: z.literal('stopped') }),
  z.object({ path: z.string(), result: z.literal('missing') }),
  z.object({ path: z.string(), result: z.literal('failed'), error: z.string() }),
  z.object({ path: z.string(), result: z.literal('gone') }),
  z.object({ path: z.string(), result: z.literal('skipped') }),
]);

export type BinResult = z.infer<typeof BinResult>;

export type RecycleBinHelper = { command: string; args: string[] };

function parseLine(line: string | undefined): BinResult | null {
  try {
    const parsed = BinResult.safeParse(JSON.parse(line ?? ''));
    return parsed.success ? parsed.data : null;
  } catch {
    return null;
  }
}

function readResults(output: string, paths: string[]): BinResult[] {
  const lines = output.split('\n').filter((line) => line !== '');
  if (lines.length !== paths.length) throw new Error(`The Recycle Bin helper gave ${lines.length} results for ${paths.length} paths.`);
  return paths.map((file, index) => {
    const result = parseLine(lines[index]);
    if (result?.path !== file) throw new Error(`The Recycle Bin helper gave no result for ${file}: ${lines[index]}`);
    return result;
  });
}

export function moveToRecycleBin(helper: RecycleBinHelper, paths: string[]): Promise<BinResult[]> {
  return new Promise((resolve, reject) => {
    const child = spawn(helper.command, helper.args, { stdio: ['pipe', 'pipe', 'pipe'], windowsHide: true });
    let output = '';
    let errors = '';
    child.stdout.setEncoding('utf8').on('data', (text: string) => (output += text));
    child.stderr.setEncoding('utf8').on('data', (text: string) => (errors += text));
    child.stdin.on('error', () => {});
    child.once('error', reject);
    child.once('close', (code) => {
      if (code !== 0) {
        reject(new Error(`The Recycle Bin helper ended with code ${code}: ${errors.trim()}`));
        return;
      }
      try {
        resolve(readResults(output, paths));
      } catch (error) {
        reject(error);
      }
    });
    child.stdin.end(paths.map((file) => `${file}\n`).join(''));
  });
}
