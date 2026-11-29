import fs from 'node:fs';
import readline from 'node:readline';

process.stderr.write('echo engine started\n');
readline.createInterface({ input: process.stdin }).on('line', (line) => {
  const later = /^\{"later":(\d+)\}$/.exec(line);
  if (later !== null) {
    setTimeout(() => {
      const lines = Array.from({ length: Number(later[1]) }, (_, n) => `${JSON.stringify({ n })}\n`).join('');
      process.stdout.write(lines, () => process.stderr.write('later written\n'));
    }, 300);
    return;
  }
  fs.appendFileSync('received.jsonl', `${line}\n`);
  const reply = {
    echo: line,
    entrypoint: process.env.CLAUDE_CODE_ENTRYPOINT ?? null,
    claudecode: process.env.CLAUDECODE ?? null,
    parentOnly: process.env.PARENT_ONLY_VARIABLE ?? null,
    configDir: process.env.CLAUDE_CONFIG_DIR ?? null,
    hasPath: Object.keys(process.env).some((name) => name.toUpperCase() === 'PATH'),
  };
  process.stdout.write(`${JSON.stringify(reply)}\n`);
});
process.stdin.on('end', () => process.exit(0));
