import { z } from 'zod';

export const appIcons = ['harness', 'git'] as const;

export const AppIcon = z.enum(appIcons);

export type AppIcon = z.infer<typeof AppIcon>;

export const appIconNames: Record<AppIcon, string> = { harness: 'Harness', git: 'Git' };

export const appIconOf = (value: unknown): AppIcon | null => (AppIcon.safeParse(value).success ? (value as AppIcon) : null);

export const windowIcon = (page: AppIcon | null | undefined, preset: AppIcon | null | undefined): AppIcon => page ?? preset ?? 'harness';

export const icoSizes = [16, 20, 24, 32, 48, 64, 256] as const;

export const appIconFile = (icon: AppIcon): string => `${icon}.ico`;

type Point = readonly [number, number];

export const gitLogo = { corner: 0.125, line: 0.119, dot: 0.145, a: [0.005, -0.384], b: [0.005, 0.405], c: [0.398, 0.01] } as const;

export function gitLogoAt(size: number, scale = 1): { center: number; half: number; corner: number; line: number; dot: number; a: Point; b: Point; c: Point; start: Point } {
  const center = size / 2;
  const half = center * scale;
  const at = ([x, y]: Point): Point => [center + x * half, center + y * half];
  const { a, b, c } = gitLogo;
  return { center, half, corner: gitLogo.corner * half, line: gitLogo.line * half, dot: gitLogo.dot * half, a: at(a), b: at(b), c: at(c), start: at([a[0] - 1, a[1] - 1]) };
}
