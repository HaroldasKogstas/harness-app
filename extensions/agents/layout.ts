import type { Agent, FlowSession } from './shared.ts';

export const boxWidth = 320;
export const boxHeight = 168;
const treeGap = 80;
const rowWidths = [1200, 1800, 2400, 3600, 4800];
const usualWrap = 4;
const wraps = [usualWrap, 6, 8, 10, 12, 2];

type Form = { height: number; sibling: number; level: number };
const roomy: Form = { height: boxHeight, sibling: 28, level: 64 };
const tight: Form = { height: 96, sibling: 20, level: 44 };
const roomyFrom = 0.75;
const roomyGain = 1.2;
const changeGain = 1.1;

export type Plan = { form: Form; row: number; wrap: number };

export const smallBoxHeight = 124;
export const listBoxWidth = 440;
const indent = 28;
export const listLeastWidth = listBoxWidth + indent;
const spine = 14;
const listGap = 12;
const listTreeGap = 36;

export const canvasPad = 24;
export const listPad = 12;

export type Placed = { sessionId: string; agent: Agent; x: number; y: number; depth: number; width: number; height: number };
export type Edge = { id: string; from: { x: number; y: number }; to: { x: number; y: number }; bend: number; path: string; length: number; target: string; live: boolean };
export type Layout = { boxes: Placed[]; edges: Edge[]; width: number; height: number };

export type Node = { agent: Agent; children: Node[]; width: number; height: number; column: number };

const rowsOf = (node: Node, wrap: number): Node[][] => Array.from({ length: Math.ceil(node.children.length / wrap) }, (_, index) => node.children.slice(index * wrap, index * wrap + wrap));

export function treeOf(session: FlowSession, wrap = usualWrap, form = roomy): Node {
  const nodes = new Map(session.agents.map((agent) => [agent.id, { agent, children: [], width: boxWidth, height: form.height, column: boxWidth } as Node]));
  const root = nodes.get(session.sessionId) ?? { agent: session.agents[0] as Agent, children: [], width: boxWidth, height: form.height, column: boxWidth };
  for (const node of nodes.values()) {
    if (node === root) continue;
    const parent = nodes.get(node.agent.parent ?? '') ?? root;
    (parent === node ? root : parent).children.push(node);
  }
  const measure = (node: Node, seen: Set<Node>): void => {
    seen.add(node);
    node.children = node.children.filter((child) => !seen.has(child));
    for (const child of node.children) measure(child, seen);
    const rows = rowsOf(node, wrap);
    if (rows.length === 0) return;
    node.column = Math.max(...node.children.map((child) => child.width));
    const span = (row: Node[]): number => (rows.length > 1 ? wrap * node.column : row.reduce((sum, child) => sum + child.width, 0)) + form.sibling * ((rows.length > 1 ? wrap : row.length) - 1);
    node.width = Math.max(boxWidth, ...rows.map(span));
    node.height = form.height + rows.reduce((sum, row) => sum + form.level + Math.max(...row.map((child) => child.height)), 0);
  };
  measure(root, new Set());
  return root;
}

export function planFor(sessions: readonly FlowSession[], view: { width: number; height: number }, last: Plan | null = null): Plan {
  const score = (plan: Plan): number => {
    const { width, height } = layout(sessions, plan);
    const zoom = Math.min(1, (view.width - canvasPad * 2) / Math.max(1, width), (view.height - canvasPad * 2) / Math.max(1, height));
    return plan.form === roomy && zoom >= roomyFrom ? zoom * roomyGain : zoom;
  };
  const plans = [roomy, tight].flatMap((form) => wraps.flatMap((wrap) => rowWidths.map((row): Plan => ({ form, row, wrap }))));
  const best = plans.map((plan) => ({ plan, score: score(plan) })).reduce((kept, next) => (next.score > kept.score * 1.01 ? next : kept));
  const kept = last ?? (plans[0] as Plan);
  return best.score > score(kept) * changeGain ? best.plan : kept;
}

const pathOf = (from: Point, to: Point, bend: number): string => `M${from.x} ${from.y}V${bend}H${to.x}V${to.y}`;

export function scaled(placed: Layout, by: number): Layout {
  if (by === 1) return placed;
  const point = ({ x, y }: Point): Point => ({ x: x * by, y: y * by });
  return {
    boxes: placed.boxes.map((box) => ({ ...box, ...point(box), width: box.width * by, height: box.height * by })),
    edges: placed.edges.map((edge) => {
      const from = point(edge.from);
      const to = point(edge.to);
      const bend = edge.bend * by;
      return { ...edge, from, to, bend, path: pathOf(from, to, bend), length: edge.length * by };
    }),
    width: placed.width * by,
    height: placed.height * by,
  };
}

export function layout(sessions: readonly FlowSession[], { form = roomy, row: rowWidth = 1200, wrap = usualWrap }: Partial<Plan> = {}): Layout {
  const boxes: Placed[] = [];
  const edges: Edge[] = [];
  let x = 0;
  let y = 0;
  let rowHeight = 0;
  let width = 0;
  for (const session of sessions) {
    if (session.agents.length === 0) continue;
    const root = treeOf(session, wrap, form);
    if (x > 0 && x + root.width > rowWidth) {
      x = 0;
      y += rowHeight + treeGap;
      rowHeight = 0;
    }
    const place = (node: Node, left: number, top: number, depth: number): void => {
      const boxX = left + (node.width - boxWidth) / 2;
      boxes.push({ sessionId: session.sessionId, agent: node.agent, x: boxX, y: top, depth, width: boxWidth, height: form.height });
      const rows = rowsOf(node, wrap);
      const grid = rows.length > 1;
      let rowTop = top + form.height + form.level;
      for (const row of rows) {
        const used = grid ? wrap * node.column + form.sibling * (wrap - 1) : row.reduce((sum, child) => sum + child.width, 0) + form.sibling * (row.length - 1);
        let childLeft = left + (node.width - used) / 2;
        for (const child of row) {
          const slot = grid ? node.column : child.width;
          const childX = childLeft + (slot - boxWidth) / 2;
          const shift = (slot - child.width) / 2;
          const from = { x: boxX + boxWidth / 2, y: top + form.height };
          const to = { x: childX + boxWidth / 2, y: rowTop };
          const bend = rowTop - form.level / 2;
          edges.push({ id: `${node.agent.id}>${child.agent.id}`, from, to, bend, path: pathOf(from, to, bend), length: Math.abs(bend - from.y) + Math.abs(to.x - from.x) + Math.abs(to.y - bend), target: child.agent.id, live: child.agent.state === 'running' });
          place(child, childLeft + shift, rowTop, depth + 1);
          childLeft += slot + form.sibling;
        }
        rowTop += form.level + Math.max(...row.map((child) => child.height));
      }
    };
    place(root, x, y, 0);
    x += root.width + treeGap;
    width = Math.max(width, x - treeGap);
    rowHeight = Math.max(rowHeight, root.height);
  }
  return { boxes, edges, width, height: boxes.length === 0 ? 0 : y + rowHeight };
}

export function listLayout(sessions: readonly FlowSession[]): Layout {
  const boxes: Placed[] = [];
  const edges: Edge[] = [];
  const roots = sessions.filter((session) => session.agents.length > 0).map((session) => ({ session, root: treeOf(session) }));
  const deepest = (node: Node): number => Math.max(0, ...node.children.map((child) => deepest(child) + 1));
  const depth = Math.max(0, ...roots.map(({ root }) => deepest(root)));
  const width = listBoxWidth + depth * indent;
  let y = 0;
  for (const { session, root } of roots) {
    const place = (node: Node, level: number): void => {
      const box = { sessionId: session.sessionId, agent: node.agent, x: level * indent, y, depth: level, width: listBoxWidth, height: smallBoxHeight };
      boxes.push(box);
      y += smallBoxHeight + listGap;
      for (const child of node.children) {
        const from = { x: box.x + spine, y: box.y + smallBoxHeight };
        const to = { x: box.x + indent, y: y + smallBoxHeight / 2 };
        edges.push({ id: `${node.agent.id}>${child.agent.id}`, from, to, bend: to.y, path: pathOf(from, to, to.y), length: Math.abs(to.y - from.y) + Math.abs(to.x - from.x), target: child.agent.id, live: child.agent.state === 'running' });
        place(child, level + 1);
      }
    };
    place(root, 0);
    y += listTreeGap - listGap;
  }
  return { boxes, edges, width, height: boxes.length === 0 ? 0 : y - listTreeGap };
}

const steps: Record<string, Point> = { ArrowLeft: { x: -1, y: 0 }, ArrowRight: { x: 1, y: 0 }, ArrowUp: { x: 0, y: -1 }, ArrowDown: { x: 0, y: 1 } };

export function nextBox(boxes: readonly Placed[], id: string, key: string): Placed | null {
  const from = boxes.find((box) => box.agent.id === id);
  const step = steps[key];
  if (from === undefined || step === undefined) return null;
  const far = (box: Placed): number => {
    const x = box.x + box.width / 2 - from.x - from.width / 2;
    const y = box.y + box.height / 2 - from.y - from.height / 2;
    const along = x * step.x + y * step.y;
    return along < 1 ? Infinity : along + 2 * Math.abs(x * step.y + y * step.x);
  };
  return boxes.reduce<Placed | null>((best, box) => (far(box) < (best === null ? Infinity : far(best)) ? box : best), null);
}

export type View = { x: number; y: number; k: number };

type Point = { x: number; y: number };

const middleOf = (points: readonly Point[]): Point => ({ x: points.reduce((sum, point) => sum + point.x, 0) / points.length, y: points.reduce((sum, point) => sum + point.y, 0) / points.length });

const spreadOf = ([a, b]: readonly Point[]): number => (a === undefined || b === undefined ? 1 : Math.max(1, Math.hypot(a.x - b.x, a.y - b.y)));

export function movedView(view: View, from: readonly Point[], now: readonly Point[], least: number, most: number): View {
  const k = Math.min(most, Math.max(least, (view.k * spreadOf(now)) / spreadOf(from)));
  const start = middleOf(from);
  const end = middleOf(now);
  return { k, x: end.x - ((start.x - view.x) * k) / view.k, y: end.y - ((start.y - view.y) * k) / view.k };
}
