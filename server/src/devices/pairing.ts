import { createHmac, hkdfSync, randomBytes, timingSafeEqual } from 'node:crypto';
import { canonicalCard, codeAlphabet, DeviceHello, deviceOrigin, deviceProtocol, PairFinish, PairFinishAnswer, pairingCode, PairStart, PairStartAnswer, type DeviceCard, type DeviceKind } from '@harness/protocol/devices';
import { publicKeyOf } from './identity.ts';
import type { Device, TrustStore } from './trust.ts';

export const offerMs = 10 * 60_000;

export const wrongTryLimit = 5;

const nonceMs = 2 * 60_000;

const nonceLimit = 20;

const answerLimit = 64 * 1024;

const knownIdText = 'This Device is paired with another key. Remove it first, then pair again.';

export function makeCode(): string {
  let value = randomBytes(8).readBigUInt64BE() >> 4n;
  let code = '';
  for (let index = 0; index < 12; index++) {
    code = (codeAlphabet[Number(value & 31n)] ?? '0') + code;
    value >>= 5n;
  }
  return code;
}

export const pairKey = (code: string, nonce: string): Buffer => Buffer.from(hkdfSync('sha256', Buffer.from(code, 'ascii'), Buffer.from(nonce, 'base64'), Buffer.from('harness-pair-v1', 'ascii'), 32));

export const pairProof = (key: Buffer, text: string): string => createHmac('sha256', key).update(text, 'utf8').digest('base64');

export function sameProof(given: string, expected: string): boolean {
  const left = Buffer.from(given, 'base64');
  const right = Buffer.from(expected, 'base64');
  return left.length === right.length && timingSafeEqual(left, right);
}

export type Offer = { code: string; kind: DeviceKind; expires: number };

export type PairingAnswer = { status: number; body: unknown };

export type Pairing = {
  open(kind: DeviceKind): Offer;
  cancel(): void;
  offer(): Offer | null;
  hello(): DeviceHello;
  start(input: unknown): PairingAnswer;
  finish(input: unknown): PairingAnswer;
  subscribe(listener: () => void): () => void;
};

type OpenOffer = Offer & { wrong: number; nonces: Map<string, number> };

export function createPairing(options: { self: () => DeviceCard; trust: Pick<TrustStore, 'pair'>; now?: () => number; code?: () => string; paired?: (device: Device) => void }): Pairing {
  const now = options.now ?? Date.now;
  const listeners = new Set<() => void>();
  let current: OpenOffer | null = null;
  const changed = () => {
    for (const listener of listeners) listener();
  };
  const end = () => {
    if (current === null) return;
    current = null;
    changed();
  };
  const live = (): OpenOffer | null => {
    if (current !== null && current.expires <= now()) end();
    return current;
  };
  const refuse = (status: number, error: string): PairingAnswer => ({ status, body: { error } });
  return {
    open(kind) {
      current = { code: (options.code ?? makeCode)(), kind, expires: now() + offerMs, wrong: 0, nonces: new Map() };
      changed();
      return { code: current.code, kind, expires: current.expires };
    },
    cancel: end,
    offer() {
      const offer = live();
      return offer === null ? null : { code: offer.code, kind: offer.kind, expires: offer.expires };
    },
    hello() {
      const self = options.self();
      return { app: 'harness', v: deviceProtocol, deviceId: self.deviceId, name: self.name, kind: self.kind, pairing: live() !== null };
    },
    start(input) {
      if (!PairStart.safeParse(input).success) return refuse(400, 'The request has a wrong form.');
      const offer = live();
      if (offer === null) return refuse(403, 'No pairing offer is open.');
      const at = now();
      for (const [nonce, until] of offer.nonces) if (until <= at) offer.nonces.delete(nonce);
      if (offer.nonces.size >= nonceLimit) return refuse(429, 'Too many pairing starts.');
      const nonce = randomBytes(32).toString('base64');
      offer.nonces.set(nonce, at + nonceMs);
      return { status: 200, body: { nonce } };
    },
    finish(input) {
      const parsed = PairFinish.safeParse(input);
      if (!parsed.success) return refuse(400, 'The request has a wrong form.');
      const offer = live();
      if (offer === null) return refuse(403, 'No pairing offer is open.');
      const { nonce, device, proof } = parsed.data;
      const until = offer.nonces.get(nonce);
      offer.nonces.delete(nonce);
      if (until === undefined || until <= now()) return refuse(403, 'The pairing start is unknown or too old.');
      const self = options.self();
      if (device.deviceId === self.deviceId) return refuse(400, 'A Device cannot pair with itself.');
      if (publicKeyOf(device.publicKey) === null) return refuse(400, 'The key of the Device has a wrong form.');
      if (device.kind !== offer.kind) return refuse(409, `This code is for a ${offer.kind === 'pc' ? 'PC' : 'phone'}.`);
      if (device.kind === 'pc' && device.origin === null) return refuse(400, 'A PC must give its address.');
      const key = pairKey(offer.code, nonce);
      if (!sameProof(proof, pairProof(key, canonicalCard(device)))) {
        offer.wrong += 1;
        if (offer.wrong >= wrongTryLimit) end();
        return refuse(403, 'The pairing code is wrong.');
      }
      end();
      const stored = options.trust.pair(device, now());
      if (stored === null) return refuse(409, knownIdText);
      options.paired?.(stored);
      return { status: 200, body: { device: self, proof: pairProof(key, `${canonicalCard(self)}|${device.publicKey}`) } };
    },
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
  };
}

export const noAnswerText = (name = 'The other PC'): string => `${name} does not answer. Check that it is on and awake, and that Tailscale runs on both PCs. A VPN program on either PC can block Tailscale: pause it, or allow Tailscale in it.`;

export const noAnswer = (error: unknown): boolean => error instanceof Error && (error.name === 'TimeoutError' || (error instanceof TypeError && error.message === 'fetch failed'));

export async function limitedBytes(response: Response, limit: number): Promise<Buffer | null> {
  const reader = response.body?.getReader();
  if (reader === undefined) return Buffer.alloc(0);
  const chunks: Uint8Array[] = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) return Buffer.concat(chunks);
    size += value.byteLength;
    if (size > limit) {
      await reader.cancel().catch(() => {});
      return null;
    }
    chunks.push(value);
  }
}

export const limitedText = async (response: Response, limit: number): Promise<string | null> => (await limitedBytes(response, limit))?.toString('utf8') ?? null;

async function readAnswer(response: Response): Promise<unknown> {
  const text = await limitedText(response, answerLimit);
  if (text === null) throw new Error('The other Device sent too much data.');
  try {
    return JSON.parse(text);
  } catch {
    throw new Error('The other Device sent an answer with a wrong form.');
  }
}

export type JoinResult = { ok: true; device: Device } | { ok: false; error: string };

export async function joinOffer(options: { origin: string; code: string; self: DeviceCard; trust: Pick<TrustStore, 'pair'>; now?: () => number; fetch?: typeof fetch; timeoutMs?: number }): Promise<JoinResult> {
  const origin = deviceOrigin(options.origin.trim());
  if (origin === null) return { ok: false, error: 'The address must be https://<name>:<port> of the other PC.' };
  const code = pairingCode(options.code);
  if (code === null) return { ok: false, error: 'The pairing code has 12 letters and digits, such as ABCD-EFGH-JKMN.' };
  const doFetch = options.fetch ?? fetch;
  const call = async (method: 'GET' | 'POST', path: string, body?: unknown): Promise<{ status: number; data: unknown }> => {
    const response = await doFetch(new URL(path, origin), {
      method,
      redirect: 'error',
      signal: AbortSignal.timeout(options.timeoutMs ?? 15_000),
      ...(body === undefined ? {} : { headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) }),
    });
    return { status: response.status, data: await readAnswer(response) };
  };
  const errorOf = (data: unknown): string | null => (typeof data === 'object' && data !== null && 'error' in data && typeof data.error === 'string' ? data.error.slice(0, 300) : null);
  try {
    const hello = await call('GET', '/device/hello');
    const greeting = DeviceHello.safeParse(hello.data);
    if (hello.status !== 200 || !greeting.success) return { ok: false, error: 'No Harness answers at this address.' };
    if (greeting.data.v !== deviceProtocol) return { ok: false, error: 'The other Harness has another version. Update both.' };
    if (greeting.data.deviceId === options.self.deviceId) return { ok: false, error: 'This is the address of this PC.' };
    if (!greeting.data.pairing) return { ok: false, error: 'That PC has no pairing code now. Click "Code for a PC" there first.' };
    const started = await call('POST', '/device/pair/start', { v: deviceProtocol });
    const nonce = PairStartAnswer.safeParse(started.data);
    if (started.status !== 200 || !nonce.success) return { ok: false, error: errorOf(started.data) ?? 'The other PC refused the pairing.' };
    const key = pairKey(code, nonce.data.nonce);
    const finished = await call('POST', '/device/pair/finish', { v: deviceProtocol, nonce: nonce.data.nonce, device: options.self, proof: pairProof(key, canonicalCard(options.self)) });
    if (finished.status !== 200) return { ok: false, error: errorOf(finished.data) ?? 'The other PC refused the pairing.' };
    const answer = PairFinishAnswer.safeParse(finished.data);
    if (!answer.success) return { ok: false, error: 'The other PC sent an answer with a wrong form.' };
    const device = answer.data.device;
    if (!sameProof(answer.data.proof, pairProof(key, `${canonicalCard(device)}|${options.self.publicKey}`))) return { ok: false, error: 'The other PC did not prove the code. The pairing stopped.' };
    if (device.deviceId !== greeting.data.deviceId || device.kind !== 'pc' || device.origin === null || publicKeyOf(device.publicKey) === null) return { ok: false, error: 'The other PC sent a wrong device card.' };
    const stored = options.trust.pair(device, (options.now ?? Date.now)());
    return stored === null ? { ok: false, error: knownIdText } : { ok: true, device: stored };
  } catch (error) {
    return { ok: false, error: noAnswer(error) ? noAnswerText() : `The pairing failed: ${error instanceof Error ? error.message.slice(0, 200) : 'unknown fault'}` };
  }
}
