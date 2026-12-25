import { z } from 'zod';

export type PermissionWait = { kind: 'permission'; id: string; tool: string; target: string | null; input: Record<string, unknown>; reason: string | null };

export type WaitQuestion = { question: string; header: string; options: { label: string; description: string; preview?: string }[]; multiSelect: boolean };

export type QuestionWait = { kind: 'question'; id: string; questions: WaitQuestion[]; at?: string };

export type FormField = { name: string; title: string; description: string | null; type: 'text' | 'number' | 'boolean' | 'choice'; choices: string[]; required: boolean };

export type FormWait = { kind: 'form'; id: string; server: string; message: string; fields: FormField[]; url: string | null };

export type PlanWait = { kind: 'plan'; id: string; plan: string; file: string | null };

export type GoalWait = { kind: 'goal'; id: string; goal: string };

export type PendingWait = PermissionWait | QuestionWait | FormWait | PlanWait | GoalWait;

export const WaitAnswer = z.union([
  z.enum(['once', 'session', 'always', 'deny', 'approve']),
  z.object({ approve: z.enum(['auto', 'ask', 'clear']), plan: z.string().optional() }),
  z.object({ text: z.string().trim().min(1) }),
  z.object({ answers: z.record(z.string(), z.string()) }),
  z.object({ content: z.record(z.string(), z.union([z.string(), z.number(), z.boolean()])) }),
]);

export type WaitAnswer = z.infer<typeof WaitAnswer>;
