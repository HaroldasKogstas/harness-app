import { directives } from '@harness/protocol/directives';
import { templateName, type PromptTemplate } from '@harness/protocol/settings';
import { harnessRoutes, type SlashCommand } from '@harness/protocol/slash';
import type { MenuCommand } from './SlashMenu.tsx';

const tail = (name: string): string => name.slice(name.lastIndexOf(':') + 1);

export function nameTaken(name: string, engine: readonly SlashCommand[]): string | null {
  if (harnessRoutes[name] !== undefined) return `/${name} is a command of the Harness.`;
  if (directives[name] !== undefined) return `/${name} is a directive line of the Harness.`;
  const command = engine.find((item) => item.name === name || tail(item.name) === name);
  return command === undefined ? null : `/${command.name} of Claude Code has this name.`;
}

export function templateError(list: readonly PromptTemplate[], index: number, engine: readonly SlashCommand[]): string | null {
  const name = list[index]?.name ?? '';
  if (name === '') return 'Type a name.';
  if (!templateName.test(name)) return 'Use only lower-case letters, digits, and hyphens.';
  if (list.some((item, other) => other !== index && item.name === name)) return 'Another template has this name.';
  return nameTaken(name, engine);
}

export function arrived(list: readonly PromptTemplate[], before: readonly PromptTemplate[], after: readonly PromptTemplate[]): PromptTemplate[] {
  const kept = list.flatMap((item) => {
    const old = before.find((other) => other.name === item.name);
    if (old === undefined || old.text !== item.text) return [item];
    return after.find((other) => other.name === item.name) ?? [];
  });
  return [...kept, ...after.filter((item) => !before.some((other) => other.name === item.name) && !kept.some((other) => other.name === item.name))];
}

export const templateRows = (list: readonly PromptTemplate[], engine: readonly SlashCommand[]): MenuCommand[] =>
  list
    .filter((item) => templateName.test(item.name) && nameTaken(item.name, engine) === null)
    .map((item) => ({ name: item.name, description: `Prompt template: ${item.text.replace(/\s+/g, ' ').trim()}`, argumentHint: '', skill: false, template: item.text }));
