import fs from 'node:fs';
import path from 'node:path';

fs.appendFileSync(path.join(process.cwd(), 'hook-marks.txt'), `${process.argv[2] ?? ''} ${Date.now()}\n`);
