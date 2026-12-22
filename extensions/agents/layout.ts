import type { Agent, FlowSession } from './shared.ts';

export const boxWidth = 320;
export const boxHeight = 168;
const siblingGap = 28;
const levelGap = 64;
const treeGap = 80;
const rowWidths = [1200, 1800, 2400, 3600, 4800];
const leastWrap = 4;
const wraps = [6, 8, 10, 12];

export const smallBoxHeight = 124;
export const listBoxWidth = 440;
const indent = 28;
export const listLeastWidth = listBoxWidth + indent;
const spine = 14;
const listGap = 12;
const listTreeGap = 36;

export type Placed = { sessionId: string; agent: Agent; x: number; y: number; depth: number; width: number; height: number };
export type Edge = { id: string; from: { x: number; y: number }; to: { x: number; y: number }; bend: number; path: string; length: number; target: string; live: boolean };
export type Layout = { boxes: Placed[]; edges: Edge[]; width: number; height: number };

type Node = { agent: Agent; children: Node[]; width: number; height: number; column: number };

const rowsOf = (node: Node, wrap: number): Node[][] => Array.from({ length: Math.ceil(node.children.length / wrap) }, (_, index) => node.children.slice(index * wrap, index * wrap + wrap));

function treeOf(session: FlowSession, wrap = leastWrap): Node {
  const nodes = new Map(session.agents.map((agent) => [agent.id, { agent, children: [], width: boxWidth, height: boxHeight, column: boxWidth } as Node]));
  const root = nodes.get(session.sessionId) ?? { agent: session.agents[0] as Agent, children: [], width: boxWidth, height: boxHeight, column: boxWidth };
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
    const span = (row: Node[]): number => (rows.length > 1 ? wrap * node.column : row.reduce((sum, child) => sum + child.width, 0)) + siblingGap * ((rows.length > 1 ? wrap : row.length) - 1);
    node.width = Math.max(boxWidth, ...rows.map(span));
    node.height = boxHeight + rows.reduce((sum, row) => sum + levelGap + Math.max(...row.map((child) => child.height)), 0);
  };
  measure(root, new Set());
  return root;
}

export function fitLayout(sessions: readonly FlowSession[], view: { width: number; height: number } | null, pad = 40): Layout {
  if (view === null) return layout(sessions);
  const score = (placed: Layout): number => Math.min(1, (view.width - pad * 2) / Math.max(1, placed.width), (view.height - pad * 2) / Math.max(1, placed.height));
  const best = (all: Layout[], gain: number): Layout => all.reduce((kept, next) => (score(next) > score(kept) * gain ? next : kept));
  const widest = Math.max(0, ...sessions.map((session) => session.agents.length - 1));
  return best([leastWrap, ...wraps.filter((wrap, index) => (wraps[index - 1] ?? leastWrap) < widest)].map((wrap) => best(rowWidths.map((row) => layout(sessions, row, wrap)), 1.01)), 1.15);
}

export function layout(sessions: readonly FlowSession[], rowWidth = 2400, wrap = leastWrap): Layout {
  const boxes: Placed[] = [];
  const edges: Edge[] = [];
  let x = 0;
  let y = 0;
  let rowHeight = 0;
  let width = 0;
  for (const session of sessions) {
    if (session.agents.length === 0) continue;
    const root = treeOf(session, wrap);
    if (x > 0 && x + root.width > rowWidth) {
      x = 0;
      y += rowHeight + treeGap;
      rowHeight = 0;
    }
    const place = (node: Node, left: number, top: number, depth: number): void => {
      const boxX = left + (node.width - boxWidth) / 2;
      boxes.push({ sessionId: session.sessionId, agent: node.agent, x: boxX, y: top, depth, width: boxWidth, height: boxHeight });
      const rows = rowsOf(node, wrap);
      const grid = rows.length > 1;
      let rowTop = top + boxHeight + levelGap;
      for (const row of rows) {
        const used = grid ? wrap * node.column + siblingGap * (wrap - 1) : row.reduce((sum, child) => sum + child.width, 0) + siblingGap * (row.length - 1);
        let childLeft = left + (node.width - used) / 2;
        for (const child of row) {
          const slot = grid ? node.column : child.width;
          const childX = childLeft + (slot - boxWidth) / 2;
          const shift = (slot - child.width) / 2;
          const from = { x: boxX + boxWidth / 2, y: top + boxHeight };
          const to = { x: childX + boxWidth / 2, y: rowTop };
          const bend = rowTop - levelGap / 2;
          edges.push({ id: `${node.agent.id}>${child.agent.id}`, from, to, bend, path: `M${from.x} ${from.y}V${bend}H${to.x}V${to.y}`, length: Math.abs(bend - from.y) + Math.abs(to.x - from.x) + Math.abs(to.y - bend), target: child.agent.id, live: child.agent.state === 'running' });
          place(child, childLeft + shift, rowTop, depth + 1);
          childLeft += slot + siblingGap;
        }
        rowTop += levelGap + Math.max(...row.map((child) => child.height));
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
        edges.push({ id: `${node.agent.id}>${child.agent.id}`, from, to, bend: to.y, path: `M${from.x} ${from.y}V${to.y}H${to.x}`, length: Math.abs(to.y - from.y) + Math.abs(to.x - from.x), target: child.agent.id, live: child.agent.state === 'running' });
        place(child, level + 1);
      }
    };
    place(root, 0);
    y += listTreeGap - listGap;
  }
  return { boxes, edges, width, height: boxes.length === 0 ? 0 : y - listTreeGap };
}
