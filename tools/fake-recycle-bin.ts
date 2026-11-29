import { randomUUID } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

const [bin, noBin] = process.argv.slice(2);
if (bin === undefined) {
  process.stderr.write('The fake Recycle Bin helper needs its bin folder, so that it never moves a file into the real Recycle Bin.\n');
  process.exit(1);
}

const inNoBin = (file: string): boolean => noBin !== undefined && file.startsWith(`${noBin}${path.sep}`);

fs.mkdirSync(bin, { recursive: true });
for (const file of fs.readFileSync(0, 'utf8').split('\n').filter((line) => line !== '')) {
  let result = 'stopped';
  if (!fs.existsSync(file)) result = 'missing';
  else if (!inNoBin(file)) {
    fs.renameSync(file, path.join(bin, `${randomUUID()}-${path.basename(file)}`));
    result = 'recycled';
  }
  process.stdout.write(`${JSON.stringify({ path: file, result })}\n`);
}
