import { expect, test } from 'vitest';
import { treemap } from './treemap.ts';

test('the tree map fills the box with one cell for each item, each with an area in proportion to its value, and no overlap', () => {
  const items = [40, 20, 10, 10, 8, 6, 4, 1, 1, 0];
  const box = { x: 0, y: 0, width: 1000, height: 320 };
  const cells = treemap(items, (value) => value, box);

  expect(cells).toHaveLength(9);
  const total = 100;
  for (const cell of cells) {
    expect(cell.width * cell.height).toBeCloseTo((cell.item / total) * box.width * box.height, 3);
    expect(cell.x).toBeGreaterThanOrEqual(-1e-9);
    expect(cell.y).toBeGreaterThanOrEqual(-1e-9);
    expect(cell.x + cell.width).toBeLessThanOrEqual(box.width + 1e-6);
    expect(cell.y + cell.height).toBeLessThanOrEqual(box.height + 1e-6);
  }
  for (const [index, a] of cells.entries())
    for (const b of cells.slice(index + 1)) {
      const overlap = Math.max(0, Math.min(a.x + a.width, b.x + b.width) - Math.max(a.x, b.x)) * Math.max(0, Math.min(a.y + a.height, b.y + b.height) - Math.max(a.y, b.y));
      expect(overlap).toBeLessThan(1e-6);
    }
  expect(treemap([], (value: number) => value, box)).toEqual([]);
});
