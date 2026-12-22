const escape = (text: string): string => text.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;').replaceAll('"', '&quot;');

export type RescuePart = 'ui' | 'server' | 'host';

const titles: Record<RescuePart, string> = { ui: 'The Harness UI failed', server: 'The engine server failed', host: 'The Session host failed' };

export function rescuePage(template: string, part: RescuePart, error: string, log: string, olderBuild: number | null): string {
  const page = template.replace('{{title}}', () => titles[part]).replace('{{error}}', () => escape(error)).replace('{{log}}', () => escape(log));
  return olderBuild === null ? page.replace(/<a id="roll-back"[^>]*>[^<]*<\/a>\s*/, '').replace(/ ?<span id="older">[^<]*<\/span>/, '') : page.replaceAll('{{build}}', String(olderBuild));
}
