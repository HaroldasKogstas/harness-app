export function holdSessionEnd(running: number, window: { isVisible(): boolean; showInactive(): void }, event: { preventDefault(): void }): void {
  if (running === 0) return;
  if (!window.isVisible()) window.showInactive();
  event.preventDefault();
}
