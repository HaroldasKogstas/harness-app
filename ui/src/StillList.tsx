import { Component, type ReactNode, type RefObject } from 'react';
import { zoomOf } from './float.ts';

export type Point = { x: number; y: number };

type Props = { list: RefObject<HTMLElement | null>; point: RefObject<Point | null>; row: string | null; own: unknown; children: ReactNode };

type Held = { part: Element; top: number } | null;

const parts = '[data-session], [data-head], button';

export class StillList extends Component<Props> {
  #home: number | null = null;

  override getSnapshotBeforeUpdate(before: Props): Held {
    const { list, point, row, own } = this.props;
    if (list.current === null) return null;
    const at = point.current;
    const under = at === null ? null : (document.elementFromPoint?.(at.x, at.y) ?? null);
    const part = at !== null ? (list.current.contains(under) ? (under?.closest(before.own === own ? parts : '[data-head]') ?? null) : null) : row === null ? null : list.current.querySelector(`[data-session=${JSON.stringify(row)}], [data-path=${JSON.stringify(row)}] > [data-head]`);
    return part === null ? null : { part, top: part.getBoundingClientRect().top };
  }

  override componentDidUpdate(_before: Props, _state: unknown, held: Held): void {
    const frame = this.props.list.current?.closest<HTMLElement>('[data-testid="sidebar-modules"]');
    if (frame == null) return;
    if (this.#home !== null && frame.scrollTop !== this.#home) this.#home = null;
    if (held?.part.isConnected === true) {
      const moved = held.part.getBoundingClientRect().top - held.top;
      if (Math.abs(moved) < 0.5) return;
      const fromHome = frame.scrollTop === 0 || this.#home !== null;
      frame.scrollTop += moved / zoomOf(frame);
      this.#home = fromHome && frame.scrollTop > 0 ? frame.scrollTop : null;
    } else if (this.#home !== null && this.props.point.current === null && this.props.row === null) {
      this.#home = null;
      frame.scrollTo({ top: 0, behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });
    }
  }

  override render(): ReactNode {
    return this.props.children;
  }
}
