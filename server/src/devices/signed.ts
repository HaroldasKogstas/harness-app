import { createHash, randomBytes, verify } from 'node:crypto';
import type { IncomingHttpHeaders } from 'node:http';
import { DeviceId } from '@harness/protocol/devices';
import type { Identity } from './identity.ts';
import { publicKeyOf } from './identity.ts';
import type { Device, TrustStore } from './trust.ts';

export const signedHeaders = { device: 'x-harness-device', time: 'x-harness-time', nonce: 'x-harness-nonce', signature: 'x-harness-signature' } as const;

export const maxSkewMs = 120_000;

export const nonceKeepMs = 5 * 60_000;

const nonceLimit = 100_000;

export const notTrustedText = 'The device is not trusted.';

export const bodyHash = (body: Buffer | string): string => createHash('sha256').update(body).digest('hex');

export const streamHash = 'stream';

export const answerHeader = 'x-harness-answer';

export const answerText = (receiver: string, nonce: string, hash: string): string => ['harness-answer-v1', receiver, nonce, hash].join('\n');

const clockHash = (time: string): string => `clock:${time}`;

export const signedText = (method: string, pathWithQuery: string, time: string, nonce: string, hash: string, receiver: string): string =>
  ['harness-device-v1', method.toUpperCase(), pathWithQuery, time, nonce, hash, receiver].join('\n');

export type SignedRequest = { method?: string; url?: string; headers: IncomingHttpHeaders };

export type Verified = { ok: true; device: Device } | { ok: false; status: 401 | 403; reason: string; headers?: Record<string, string> };

export type Signer = {
  headersFor(receiver: string, method: string, pathWithQuery: string, body?: Buffer | string): Record<string, string>;
  verifySigned(request: SignedRequest, body?: Buffer | string): Verified;
  verifyStream(request: SignedRequest): Verified;
  signedFetch(device: Pick<Device, 'deviceId' | 'origin'>, method: string, pathWithQuery: string, body?: unknown, timeoutMs?: number): Promise<Response>;
  answered(receiver: string, nonce: string, status: number, headers: IncomingHttpHeaders): boolean;
  clockOf(receiver: string): number | null | undefined;
};

const one = (value: string | string[] | undefined): string | null => (typeof value === 'string' ? value : null);

function signedBy(publicKey: string, text: string, signature: string): boolean {
  const key = publicKeyOf(publicKey);
  try {
    return key !== null && verify('sha256', Buffer.from(text, 'utf8'), key, Buffer.from(signature, 'base64'));
  } catch {
    return false;
  }
}

export function createSigner(options: { identity: Identity; trust: Pick<TrustStore, 'trusted'>; now?: () => number; fetch?: typeof fetch }): Signer {
  const now = options.now ?? Date.now;
  const doFetch = options.fetch ?? fetch;
  const used = new Map<string, number>();
  const clocks = new Map<string, number | null>();
  const purge = (at: number) => {
    for (const [key, until] of used) {
      if (until > at) break;
      used.delete(key);
    }
  };
  const headersFor = (receiver: string, method: string, pathWithQuery: string, body: Buffer | string = '') => {
    const time = String(now() + (clocks.get(receiver) ?? 0));
    const nonce = randomBytes(16).toString('base64url');
    return {
      [signedHeaders.device]: options.identity.deviceId,
      [signedHeaders.time]: time,
      [signedHeaders.nonce]: nonce,
      [signedHeaders.signature]: options.identity.sign(signedText(method, pathWithQuery, time, nonce, bodyHash(body), receiver)),
    };
  };
  const verifyHash = (request: SignedRequest, hash: string): Verified => {
    const deviceId = one(request.headers[signedHeaders.device]);
    const time = one(request.headers[signedHeaders.time]);
    const nonce = one(request.headers[signedHeaders.nonce]);
    const signature = one(request.headers[signedHeaders.signature]);
    if (deviceId === null || time === null || nonce === null || signature === null) return { ok: false, status: 401, reason: 'The request has no signature.' };
    if (!DeviceId.safeParse(deviceId).success || !/^\d{1,16}$/.test(time) || !/^[A-Za-z0-9_-]{22}$/.test(nonce) || signature.length > 200 || !/^[A-Za-z0-9+/]+={0,2}$/.test(signature)) {
      return { ok: false, status: 401, reason: 'The signature headers have a wrong form.' };
    }
    const device = options.trust.trusted(deviceId);
    if (device === null) return { ok: false, status: 403, reason: notTrustedText };
    if (!signedBy(device.publicKey, signedText(request.method ?? 'GET', request.url ?? '/', time, nonce, hash, options.identity.deviceId), signature)) return { ok: false, status: 403, reason: 'The signature is wrong.' };
    const at = now();
    if (Math.abs(at - Number(time)) > maxSkewMs) {
      const own = String(at);
      return { ok: false, status: 401, reason: 'The request time is too far from the time of this Device.', headers: { [signedHeaders.time]: own, [answerHeader]: options.identity.sign(answerText(deviceId, nonce, clockHash(own))) } };
    }
    purge(at);
    const usedKey = `${deviceId}:${nonce}`;
    if (used.has(usedKey)) return { ok: false, status: 403, reason: 'The request was used before.' };
    if (used.size >= nonceLimit) return { ok: false, status: 403, reason: 'Too many requests.' };
    used.set(usedKey, at + nonceKeepMs);
    return { ok: true, device };
  };
  const answered = (receiver: string, nonce: string, status: number, headers: IncomingHttpHeaders): boolean => {
    if (status !== 401) {
      if (clocks.get(receiver) === null) clocks.delete(receiver);
      return false;
    }
    const time = one(headers[signedHeaders.time]);
    const proof = one(headers[answerHeader]);
    const publicKey = options.trust.trusted(receiver)?.publicKey ?? '';
    const known = time !== null && /^\d{1,16}$/.test(time) && proof !== null && signedBy(publicKey, answerText(options.identity.deviceId, nonce, clockHash(time)), proof);
    const ahead = known ? Number(time) - now() : null;
    if (ahead !== null && Math.abs(ahead) <= maxSkewMs) clocks.delete(receiver);
    else clocks.set(receiver, ahead);
    return known;
  };
  return {
    headersFor,
    answered,
    clockOf: (receiver) => clocks.get(receiver),
    verifySigned: (request, body = '') => verifyHash(request, bodyHash(body)),
    verifyStream: (request) => verifyHash(request, streamHash),
    async signedFetch(device, method, pathWithQuery, body, timeoutMs = 15_000) {
      if (device.origin === null) throw new Error('The Device has no address.');
      if (!pathWithQuery.startsWith('/') || pathWithQuery.startsWith('//')) throw new Error('The path must start with one slash.');
      const text = body === undefined ? '' : JSON.stringify(body);
      const url = new URL(pathWithQuery, device.origin);
      const signal = AbortSignal.timeout(timeoutMs);
      const send = async (): Promise<{ answer: Response; again: boolean }> => {
        const headers: Record<string, string> = { ...headersFor(device.deviceId, method, pathWithQuery, text), ...(body === undefined ? {} : { 'content-type': 'application/json' }) };
        const answer = await doFetch(url, { method, headers, ...(body === undefined ? {} : { body: text }), redirect: 'error', signal });
        return { answer, again: answered(device.deviceId, headers[signedHeaders.nonce] ?? '', answer.status, Object.fromEntries(answer.headers)) };
      };
      const first = await send();
      return first.again ? (await send()).answer : first.answer;
    },
  };
}
