import fs from 'node:fs';
import { pathToFileURL } from 'node:url';

export type PlayerWindow = { run(script: string): Promise<boolean>; destroy(): void };

export const longestSoundMs = 10_000;

export const stuckMs = longestSoundMs + 5_000;

export type SoundPlayerOptions = { devFile: string | null; makeWindow(): PlayerWindow; log?: (line: string) => void };

export function createSoundPlayer(options: SoundPlayerOptions): { play(file: string, volume: number): Promise<boolean>; close(): void } {
  let window: PlayerWindow | null = null;
  let queue: Promise<unknown> = Promise.resolve();

  function script(file: string, volume: number): string {
    const url = JSON.stringify(pathToFileURL(file).href);
    return `new Promise((done) => { const audio = new Audio(${url}); audio.volume = ${Math.min(1, Math.max(0, volume))}; const late = setTimeout(() => { audio.pause(); done(true); }, ${longestSoundMs}); const end = (played) => { clearTimeout(late); done(played); }; audio.onended = () => end(true); audio.onerror = () => end(false); audio.play().catch(() => end(false)); })`;
  }

  async function playNow(file: string, volume: number): Promise<boolean> {
    if (!fs.existsSync(file)) return false;
    if (options.devFile !== null) {
      fs.appendFileSync(options.devFile, `${file}\n`);
      return true;
    }
    const current = (window ??= options.makeWindow());
    let timer: NodeJS.Timeout | undefined;
    const stuck = new Promise<never>((_resolve, reject) => {
      timer = setTimeout(() => reject(new Error(`The sound did not end in ${stuckMs / 1000} s.`)), stuckMs);
    });
    return Promise.race([current.run(script(file, volume)), stuck])
      .finally(() => clearTimeout(timer))
      .catch((error: unknown) => {
        options.log?.(`The sound player window failed, so the next sound makes a new one: ${error instanceof Error ? error.message : String(error)}`);
        current.destroy();
        if (window === current) window = null;
        return false;
      });
  }

  return {
    play(file, volume) {
      const played = queue.then(() => playNow(file, volume));
      queue = played.catch(() => {});
      return played;
    },
    close() {
      window?.destroy();
      window = null;
    },
  };
}
