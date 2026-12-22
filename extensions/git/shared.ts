import { defineShared, type ServerApi, type ServerHalf } from '@harness/extension-api';
import { s1, s1Settings } from './schemas/s1.ts';
import { s2, s2Settings } from './schemas/s2.ts';
import { s3, s3Settings } from './schemas/s3.ts';
import { s4, s4Settings } from './schemas/s4.ts';

export * from './schemas/s1.ts';
export * from './schemas/s2.ts';
export * from './schemas/s3.ts';
export * from './schemas/s4.ts';
export * from './schemas/forms.ts';
export * from './steps.ts';
export * from './ref-names.ts';

export const shared = defineShared({
  about: { title: 'Git', adds: 'The Git page and its settings. Git in the status line stays.' },
  settings: { ...s1Settings, ...s2Settings, ...s3Settings, ...s4Settings },
  data: { ...s1.data, ...s2.data, ...s3.data, ...s4.data },
  actions: { ...s1.actions, ...s2.actions, ...s3.actions, ...s4.actions },
});

type Half = ServerHalf<typeof shared>;

export type GitServerApi = ServerApi<typeof shared>;

export type GitPart<D extends keyof Half['data'] = never, A extends keyof Half['actions'] = never> = { data: Pick<Half['data'], D>; actions: Pick<Half['actions'], A> };

export function notBuilt(part: string): never {
  throw new Error(`${part} is not built yet.`);
}
