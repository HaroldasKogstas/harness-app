import { PageValues } from './placement.ts';

type Page = { id: number; send(channel: 'new-page' | 'keep-page', leaves?: boolean): void };

const after = (ms: number): Promise<void> => new Promise((resolve) => void setTimeout(resolve, ms));

export function createLeaving(limits: { quietMs: number; keepMs: number }) {
  const waits = new Map<number, (values: PageValues) => void>();
  return {
    kept(page: number, values: unknown): void {
      const read = PageValues.safeParse(values);
      if (read.success) waits.get(page)?.(read.data);
    },
    async ask(page: Page, hurry: Promise<unknown> | null): Promise<PageValues> {
      const answer = new Promise<PageValues>((resolve) => void waits.set(page.id, resolve));
      if (hurry !== null) {
        page.send('new-page', true);
        await Promise.race([answer, hurry, after(limits.quietMs)]);
      }
      page.send('keep-page');
      return Promise.race([answer, after(limits.keepMs).then(() => ({}))]);
    },
  };
}
