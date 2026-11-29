import fs from 'node:fs';
import type { AutostartState } from '@harness/protocol';

export function autostartState(login: { openAtLogin: boolean; executableWillLaunchAtLogin?: boolean }): AutostartState {
  if (!login.openAtLogin) return 'off';
  return login.executableWillLaunchAtLogin === false ? 'off-in-task-manager' : 'on';
}

export function stubAutostart(file: string): { get(): AutostartState; set(on: boolean): AutostartState } {
  const get = (): AutostartState => {
    try {
      return (JSON.parse(fs.readFileSync(file, 'utf8')) as { on?: unknown }).on === false ? 'off' : 'on';
    } catch {
      return 'on';
    }
  };
  return {
    get,
    set(on) {
      fs.writeFileSync(file, JSON.stringify({ on }));
      return get();
    },
  };
}
