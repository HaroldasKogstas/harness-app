import { expect, test, vi } from 'vitest';
import type { ClientMessage, ServerMessage } from '@harness/protocol';
import { createPeerChannel } from './channel.ts';

const laptop = 'bbbbbbbb-0000-4000-8000-000000000002';

const desk = 'aaaaaaaa-0000-4000-8000-000000000001';

test('a call ends with its own answer, with a refusal, with the end of the channel, with the end of the engine server, or after its time', async () => {
  vi.useFakeTimers();
  try {
    const posted: ClientMessage[] = [];
    const channel = createPeerChannel((message) => posted.push(message), () => 'travel-laptop');
    const from = (message: ServerMessage, device = laptop) => channel.receive({ type: 'peer-message', device, message });
    const rename = (sessionId: string) => channel.call(laptop, { type: 'session-rename', sessionId, name: 'New name' }, 'session-rename-result');
    const ends = (call: Promise<unknown>) => call.then((value) => value, (error: Error) => error.message);
    const heard: ServerMessage[] = [];
    const quiet = channel.subscribe(laptop, (message) => heard.push(message));

    const [first, second] = [ends(rename('s1')), ends(rename('s2'))];
    from({ type: 'session-rename-result', sessionId: 's2', error: null }, desk);
    from({ type: 'session-rename-result', sessionId: 's2', error: null });
    expect(await second).toEqual({ type: 'session-rename-result', sessionId: 's2', error: null });
    from({ type: 'remote-refused', kind: 'session-rename', share: 'control', text: 'travel-laptop does not share Control with this Device.' });
    expect(await first).toBe('travel-laptop does not share Control with this Device.');
    expect(heard).toHaveLength(2);
    quiet();

    const failed = ends(rename('s1'));
    channel.receive({ type: 'peer-channel', device: desk, state: 'failed', error: 'desk-pc is off.' });
    channel.receive({ type: 'peer-channel', device: laptop, state: 'on', error: null });
    channel.receive({ type: 'peer-channel', device: laptop, state: 'failed', error: 'travel-laptop does not answer.' });
    expect(await failed).toBe('travel-laptop does not answer.');

    const lost = ends(rename('s1'));
    channel.lost();
    expect(await lost).toBe('This window lost its engine server. Try again.');

    const late = ends(rename('s1'));
    await vi.advanceTimersByTimeAsync(30_000);
    expect(await late).toBe('travel-laptop did not answer. Try again.');
    expect(posted.every((message) => message.type === 'peer-send' && message.device === laptop)).toBe(true);
    expect(heard).toHaveLength(2);
  } finally {
    vi.useRealTimers();
  }
});
