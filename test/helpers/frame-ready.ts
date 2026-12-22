import { beforeAll } from 'vitest';
import { commands } from 'vitest/browser';

beforeAll(() => (commands as unknown as { frameReady(): Promise<void> }).frameReady());
