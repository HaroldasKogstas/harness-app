import { spawnSync } from 'node:child_process';
import { readCurrent, writeCurrent } from '@harness/protocol/builds';
import { loadConfig, type HarnessConfig } from '@harness/protocol/config';
import { awaitApplied, connectHost, type Applied } from '@harness/protocol/pipe-client';
import { keepPhoneApp } from './android.ts';
import { stopInsidePackage } from './app-package.ts';
import { failedBuild, makeBuild, realSource } from './build.ts';

export type { Applied };

export async function applyBuild(config: HarnessConfig, build: number): Promise<Applied | null> {
  const socket = await connectHost(config);
  if (socket === null) return null;
  const result = await awaitApplied(socket, { __host: 'apply', build });
  if (result === null) throw new Error(`The Session host closed the pipe before it gave the result of build ${build}.`);
  return result;
}

export function report(result: Applied): string {
  if (!result.ok) return [`Build ${result.build} failed: ${result.error ?? ''}`, result.log, `Build ${result.running} runs again.`].filter((line) => line !== '').join('\n');
  const parts = result.parts.length === 0 ? 'No part changed.' : `Changed: ${result.parts.join(', ')}.`;
  const host = result.parts.includes('host') ? ' The Session host change runs as a Full restart when no Session is busy and Admin mode is off.' : '';
  return `Build ${result.build} runs. ${parts}${host}`;
}

export async function applyOrMakeCurrent(config: HarnessConfig, build: number): Promise<{ ok: boolean; text: string }> {
  const result = await applyBuild(config, build);
  if (result !== null) return { ok: result.ok, text: report(result) };
  writeCurrent(config.dataDir, { current: build, lastGood: readCurrent(config.dataDir)?.current ?? build });
  return { ok: true, text: `No Session host runs, so build ${build} is the current build. Start Harness.exe to run it.` };
}

if (import.meta.main) {
  stopInsidePackage('apply');
  const config = loadConfig(process.env);
  if (!process.argv.includes('--no-check') && spawnSync('npm', ['run', 'check'], { stdio: 'inherit', shell: true }).status !== 0) {
    process.stdout.write('npm run check failed, so nothing changed.\n');
    process.exit(1);
  }
  const { number } = await Promise.resolve().then(() => makeBuild(config.dataDir, realSource(), { publish: false })).catch(failedBuild);
  const { ok, text } = await applyOrMakeCurrent(config, number).catch((error: unknown) => ({ ok: false, text: error instanceof Error ? error.message : String(error) }));
  process.stdout.write(`${text}\n`);
  const phone = ok ? keepPhoneApp(config.dataDir, process.env) : null;
  if (phone !== null) process.stdout.write(`${phone}\n`);
  process.exit(ok ? 0 : 1);
}
