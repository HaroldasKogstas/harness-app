export type RawCommit = { sha: string; parents: string[]; author: string; email: string; time: number; subject: string; body: string };

export type LaneRow = { node: number; color: number; edges: number[] };

export const laneColors = 8;

export const logFormat = '--format=%H%x00%P%x00%aN%x00%aE%x00%at%x00%s%x00%b';

const fieldCount = 7;

export function createLogParser(onCommit: (commit: RawCommit) => void): { push(text: string): void; end(): void } {
  let rest = '';
  let fields: string[] = [];
  const take = (field: string): void => {
    fields.push(field);
    if (fields.length < fieldCount) return;
    const [sha = '', parents = '', author = '', email = '', time = '0', subject = '', body = ''] = fields;
    fields = [];
    const id = sha.replace(/^\s+/, '');
    if (id === '') return;
    onCommit({ sha: id, parents: parents === '' ? [] : parents.split(' '), author, email, time: Number(time) * 1000, subject, body: body.trim() });
  };
  return {
    push(text) {
      const parts = (rest + text).split('\0');
      rest = parts.pop() ?? '';
      for (const part of parts) take(part);
    },
    end() {
      if (rest !== '' && fields.length === fieldCount - 1) take(rest);
      rest = '';
      fields = [];
    },
  };
}

export type Seen = { show: boolean; lost: boolean; parents: readonly string[]; owner: string | null };

export type VisibilityOptions = { head: string | null; tips: readonly string[]; collapsed: readonly string[]; lost: boolean };

export function isCollapsed(collapsed: readonly string[], sha: string): boolean {
  return collapsed.includes(sha) || (collapsed.includes('*') && !collapsed.includes(`!${sha}`));
}

export function createVisibility(options: VisibilityOptions): { see(sha: string, parents: readonly string[]): Seen } {
  const shown = new Set<string>();
  const owners = new Map<string, string>();
  const reached = new Set(options.tips);
  const folds = options.collapsed.length > 0;
  return {
    see(sha, parents) {
      const lost = options.lost && !reached.has(sha);
      if (options.lost) {
        reached.delete(sha);
        if (!lost) for (const parent of parents) reached.add(parent);
      }
      const owner = owners.get(sha) ?? null;
      const show = !folds || sha === options.head || shown.has(sha) || owner === null;
      shown.delete(sha);
      owners.delete(sha);
      if (!folds) return { show, lost, parents, owner: null };
      if (!show) {
        for (const parent of parents) if (!shown.has(parent) && !owners.has(parent)) owners.set(parent, owner as string);
        return { show, lost, parents, owner };
      }
      const folded = parents.length > 1 && isCollapsed(options.collapsed, sha);
      parents.forEach((parent, order) => {
        if (!folded || order === 0) {
          shown.add(parent);
          owners.delete(parent);
        } else if (!shown.has(parent) && !owners.has(parent)) owners.set(parent, sha);
      });
      return { show, lost, parents: folded ? parents.slice(0, 1) : parents, owner: null };
    },
  };
}

type Lane = { sha: string; color: number };

export function createLanes(head: string | null = null): { add(sha: string, parents: readonly string[]): LaneRow } {
  const lanes: Array<Lane | null> = [];
  let nextColor = head === null ? 0 : 1;
  const newColor = (): number => nextColor++ % laneColors;

  return {
    add(sha, parents) {
      const edges: number[] = [];
      const into: number[] = [];
      lanes.forEach((lane, index) => {
        if (lane?.sha === sha) into.push(index);
      });
      const free = (after: number): number => {
        for (let index = after; index < lanes.length; index++) if (lanes[index] == null) return index;
        return Math.max(lanes.length, after);
      };
      const node = into[0] ?? free(0);
      const color = sha === head ? 0 : into.length > 0 ? (lanes[node] as Lane).color : newColor();
      lanes.forEach((lane, index) => {
        if (lane === null) return;
        if (lane.sha === sha) edges.push(index, node, lane.color, 1);
        else edges.push(index, index, lane.color, 0);
      });
      for (const index of into) lanes[index] = null;
      parents.forEach((parent, order) => {
        if (order === 0) {
          lanes[node] = { sha: parent, color };
          edges.push(node, node, color, 2);
          return;
        }
        const existing = lanes.findIndex((lane, index) => index !== node && lane?.sha === parent);
        if (existing !== -1) {
          edges.push(node, existing, (lanes[existing] as Lane).color, 2);
          return;
        }
        const slot = free(node + 1);
        const lane = { sha: parent, color: newColor() };
        lanes[slot] = lane;
        edges.push(node, slot, lane.color, 2);
      });
      for (let index = 0; index < lanes.length; index++) if (lanes[index] === undefined) lanes[index] = null;
      while (lanes.length > 0 && lanes.at(-1) === null) lanes.pop();
      if (lanes.includes(null)) {
        const column: number[] = [];
        let used = 0;
        for (let index = 0; index < lanes.length; index++) {
          column.push(used);
          const lane = lanes[index];
          if (lane != null) lanes[used++] = lane;
        }
        lanes.length = used;
        for (let index = 0; index + 3 < edges.length; index += 4) if (edges[index + 3] !== 1) edges[index + 1] = column[edges[index + 1] as number] as number;
      }
      return { node, color, edges };
    },
  };
}
