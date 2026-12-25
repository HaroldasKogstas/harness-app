import type { HelperAnswer } from './admin-link.ts';

const leftMax = 20_000;

const str = (value: unknown): string => (typeof value === 'string' ? value : '');

export const secondsText = (ms: number): string => `${(ms / 1000).toFixed(ms < 10_000 ? 1 : 0)} s`;

export function runText(answer: HelperAnswer, seconds: number): string {
  if (typeof answer.error === 'string') return `The command did not run: ${answer.error}`;
  const time = secondsText(Number(answer.ms));
  const left = Number(answer.left) || 0;
  const cut = answer.timedOut === true || answer.stopped === true;
  const head =
    answer.timedOut === true
      ? `Stopped at the time limit of ${seconds} s, with each process that the command started.`
      : answer.stopped === true
        ? `Stopped after ${time}, with each process that the command started.`
        : `Exit code ${String(answer.code)} (${time}).`;
  const parts = [`${head}${left > 0 && !cut ? ` ${left === 1 ? 'A process that it started still runs' : `${left} processes that it started still run`}.` : ''}`];
  const out = str(answer.out).trimEnd();
  const err = str(answer.err).trimEnd();
  if (out !== '') parts.push(`Output:\n${out}`);
  if (err !== '') parts.push(`Errors:\n${err}`);
  if (out === '' && err === '') parts.push('No output.');
  return parts.join('\n\n');
}

export const firstLine = (command: string): string => (command.trim().split(/\r?\n/)[0] ?? '').slice(0, 200);

export function leftText(input: { command: string; shell: string; seconds: number }, answer: HelperAnswer): string {
  const text = runText(answer, input.seconds);
  const short = text.length <= leftMax ? text : `${text.slice(0, leftMax / 2)}\n[... cut out here ...]\n${text.slice(-leftMax / 2)}`;
  return `[Harness] The Harness restarted while your command with administrator rights ran. The command went on, so do not run it again for this step.\n${input.shell}> ${input.command}\n\n${short}`;
}

export const sameRunText = 'This is the result of the same command from before the restart of the Harness, so it did not run a second time. Call the tool again to run it again.';
