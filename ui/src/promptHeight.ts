export function editorCap({ view, rest, floor }: { view: number; rest: number; floor: number }): number {
  return Math.max(view * 0.4 - rest, floor);
}
