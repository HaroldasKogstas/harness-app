export const waterLooks = ['waves-2', 'waves-1', 'whiplash', 'rain', 'ripples', 'fire', 'life', 'warp', 'drift', 'magnet', 'storm', 'lava'] as const;

export type WaterLook = (typeof waterLooks)[number];
