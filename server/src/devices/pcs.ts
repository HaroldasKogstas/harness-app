import { sharesFor, type DeviceCard } from '@harness/protocol/devices';
import type { Settings } from '@harness/protocol/settings';
import type { Identity } from './identity.ts';
import { sendJson, type DeviceRoute } from './listener.ts';
import { sendSigned } from './signed-answer.ts';
import type { TrustStore } from './trust.ts';

export const pcsPath = '/device/pcs';

export type KnownPc = Pick<DeviceCard, 'deviceId' | 'name' | 'kind' | 'publicKey'> & { origin: string };

export function pcsRoute(options: { trust: Pick<TrustStore, 'list'>; settings: () => Settings['devices']; identity: () => Pick<Identity, 'sign'> }): DeviceRoute {
  return {
    path: pcsPath,
    methods: ['GET'],
    proof: 'signed',
    handle(req, res, { device }) {
      if (device?.kind !== 'phone' || !sharesFor(device.kind, options.settings().shares, device.shares).sessions) return sendJson(res, 403, { error: 'This PC does not share its Sessions with this Device.' });
      const pcs: KnownPc[] = options.trust.list().flatMap((item) => (item.state === 'trusted' && item.kind === 'pc' && item.origin !== null ? [{ deviceId: item.deviceId, name: item.name, kind: item.kind, publicKey: item.publicKey, origin: item.origin }] : []));
      sendSigned(req, res, { deviceId: device.deviceId, sign: (text) => options.identity().sign(text) }, { pcs });
    },
  };
}
