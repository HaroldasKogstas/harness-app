import { toolName } from '@harness/protocol/tools';

const targetKeys = ['command', 'file_path', 'path', 'url', 'pattern', 'query', 'plan', 'folder'];

const firstLine = (value: string): string => value.split('\n').find((line) => line.trim() !== '')?.trim() ?? '';

export function targetOf(input: Record<string, unknown>): string | null {
  const target = targetKeys.map((key) => input[key]).find((value): value is string => typeof value === 'string' && value.trim() !== '');
  return target === undefined ? null : (target.trim().split('\n')[0] ?? null);
}

export function waitText(tool: string, input: Record<string, unknown>): string {
  const questions = Array.isArray(input.questions) ? (input.questions as Array<Record<string, unknown>>) : [];
  if (typeof questions[0]?.question === 'string' && questions[0].question.trim() !== '') return firstLine(questions[0].question);
  const target = targetOf(input);
  return target === null ? toolName(tool) : `${toolName(tool)}: ${target}`;
}
