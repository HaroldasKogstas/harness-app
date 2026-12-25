export function endSelectionInView(scroller: HTMLElement, { clientX, clientY }: { clientX: number; clientY: number }): void {
  const selection = document.getSelection();
  if (selection === null || selection.isCollapsed || !scroller.contains(selection.anchorNode) || scroller.contains(selection.focusNode)) return;
  const box = scroller.getBoundingClientRect();
  const within = (value: number, from: number, to: number): number => Math.min(Math.max(value, from + 2), to - 2);
  const edge = document.caretRangeFromPoint(within(clientX, box.left, box.left + scroller.clientWidth), within(clientY, box.top, box.bottom));
  if (edge !== null && scroller.contains(edge.startContainer)) selection.extend(edge.startContainer, edge.startOffset);
}

const blocks = 'p, li, pre, td, th, h1, h2, h3, h4, h5, h6, [data-row]';

type Point = [node: Node, offset: number];

function pointAt(block: Element, at: number): Point {
  const texts = document.createTreeWalker(block, NodeFilter.SHOW_TEXT);
  let point: Point = [block, 0];
  let left = at;
  for (let node = texts.nextNode(); node !== null; node = texts.nextNode()) {
    const length = node.nodeValue?.length ?? 0;
    point = [node, Math.min(left, length)];
    if (left <= length) break;
    left -= length;
  }
  return point;
}

function inText(content: HTMLElement, node: Node | null, offset: number): (node: Node | null, offset: number) => Point | null {
  const block = node instanceof Text && content.contains(node) ? (node.parentElement?.closest(blocks) ?? null) : null;
  if (node === null || block === null) return () => null;
  const before = document.createRange();
  before.setStart(block, 0);
  before.setEnd(node, offset);
  const at = before.toString().length;
  return (nodeNow, offsetNow) => (block.isConnected && (nodeNow !== node || offsetNow !== offset) ? pointAt(block, at) : null);
}

export function keptSelection(content: HTMLElement | null): () => void {
  const selection = document.getSelection();
  if (content === null || selection === null) return () => {};
  const anchor = inText(content, selection.anchorNode, selection.anchorOffset);
  const focus = inText(content, selection.focusNode, selection.focusOffset);
  return () => {
    const { anchorNode, anchorOffset, focusNode, focusOffset } = selection;
    const from = anchor(anchorNode, anchorOffset);
    const to = focus(focusNode, focusOffset);
    if ((from === null && to === null) || anchorNode === null || focusNode === null) return;
    selection.setBaseAndExtent(...(from ?? [anchorNode, anchorOffset]), ...(to ?? [focusNode, focusOffset]));
  };
}
