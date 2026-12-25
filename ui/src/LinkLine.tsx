import { Spinner } from './Spinner.tsx';
import type { LineView } from './remote/line.ts';

const gap = 24;

export const lineText = (view: LineView, pc: string | null, prompts: number): string =>
  `${view === 'offline' ? 'This PC has no network.' : `No connection${pc === null ? '' : ` to ${pc}`}.`} ${prompts === 0 ? 'Trying again…' : `Your ${prompts === 1 ? 'Prompt goes' : 'Prompts go'} out when it is back.`}`;

export function LinkLine({ text, atOnce = false }: { text: string; atOnce?: boolean }) {
  const page = document.querySelector('[data-testid="page"]')?.getBoundingClientRect() ?? { left: 0, width: window.innerWidth };
  return (
    <p role="status" data-testid="reconnecting" style={{ left: page.left + page.width / 2, maxWidth: page.width - gap }} className={`pointer-events-none fixed top-[62px] z-40 flex w-max -translate-x-1/2 items-center gap-2 rounded-[3px] border border-acc bg-raised px-4 py-2 text-acc2 shadow-(--shadow-float) ${atOnce ? '' : 'link-line'}`}>
      <Spinner />
      {text}
    </p>
  );
}
