const pixelsPerNotch = 100;
let windowZoom = 1;

export function setWheelZoom(factor: number): void {
  windowZoom = factor;
}

export const notchesOf = (event: { deltaY: number }): number => (event.deltaY * windowZoom) / pixelsPerNotch;
