const escape = (text: string): string => text.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;').replaceAll('"', '&quot;');

export function rescuePage(template: string, error: string, log: string): string {
  return template.replace('{{error}}', () => escape(error)).replace('{{log}}', () => escape(log));
}
