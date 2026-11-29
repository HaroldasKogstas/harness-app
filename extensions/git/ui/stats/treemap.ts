export type Cell<T> = { item: T; x: number; y: number; width: number; height: number };

type Box = { x: number; y: number; width: number; height: number };

function worst(row: readonly number[], side: number): number {
  const sum = row.reduce((total, value) => total + value, 0);
  const most = Math.max(...row);
  const least = Math.min(...row);
  return Math.max((side * side * most) / (sum * sum), (sum * sum) / (side * side * least));
}

export function treemap<T>(items: readonly T[], valueOf: (item: T) => number, box: Box): Cell<T>[] {
  const total = items.reduce((sum, item) => sum + Math.max(0, valueOf(item)), 0);
  const sorted = items.filter((item) => valueOf(item) > 0).sort((a, b) => valueOf(b) - valueOf(a));
  if (total <= 0 || box.width <= 0 || box.height <= 0) return [];
  const scale = (box.width * box.height) / total;
  const cells: Cell<T>[] = [];
  let free = { ...box };
  let index = 0;
  while (index < sorted.length) {
    const side = Math.min(free.width, free.height);
    const row: T[] = [];
    const areas: number[] = [];
    while (index < sorted.length) {
      const item = sorted[index] as T;
      const area = valueOf(item) * scale;
      if (areas.length > 0 && worst([...areas, area], side) > worst(areas, side)) break;
      row.push(item);
      areas.push(area);
      index++;
    }
    const sum = areas.reduce((total, value) => total + value, 0);
    if (free.width >= free.height) {
      const width = free.height > 0 ? sum / free.height : 0;
      let y = free.y;
      row.forEach((item, at) => {
        const height = width > 0 ? (areas[at] ?? 0) / width : 0;
        cells.push({ item, x: free.x, y, width, height });
        y += height;
      });
      free = { x: free.x + width, y: free.y, width: free.width - width, height: free.height };
    } else {
      const height = free.width > 0 ? sum / free.width : 0;
      let x = free.x;
      row.forEach((item, at) => {
        const width = height > 0 ? (areas[at] ?? 0) / height : 0;
        cells.push({ item, x, y: free.y, width, height });
        x += width;
      });
      free = { x: free.x, y: free.y + height, width: free.width, height: free.height - height };
    }
  }
  return cells;
}
