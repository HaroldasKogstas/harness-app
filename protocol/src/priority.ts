import os from 'node:os';

const above = os.constants.priority.PRIORITY_ABOVE_NORMAL;

export function raisePriority(pid = process.pid): void {
  try {
    if (os.getPriority(pid) !== above) os.setPriority(pid, above);
  } catch {
    return;
  }
}
