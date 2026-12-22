import { z } from 'zod';
import { RemoteFolder, sharesFor, type DevicePlaces } from '@harness/protocol/devices';
import type { WorktreeRow } from '@harness/protocol/launch';
import type { Log } from '@harness/protocol/log';
import { folderKey } from '@harness/protocol/project-join';
import type { Settings } from '@harness/protocol/settings';
import { sendJson, type DeviceRoutes } from './listener.ts';
import { limitedText } from './pairing.ts';
import type { Signer } from './signed.ts';
import type { TrustStore } from './trust.ts';

export const devicePlacesPath = '/device/places';

export const devicePlacesVersion = 1;

const askMs = 8_000;

const mostPlaces = 200;

const answerLimit = 512 * 1024;

export const DevicePlacesRequest = z.object({ v: z.number().int().min(1), folder: RemoteFolder });

const Text = (max: number) => z.string().min(1).max(max).refine((text) => !/[\u0000-\u001f\u007f-\u009f\u2028\u2029]/.test(text));

const Place = z.object({ path: Text(1000), name: Text(300), branch: Text(300).nullable().catch(null), commit: Text(80).nullable().catch(null), main: z.boolean().catch(false), off: Text(300).nullable().catch(null) });

const Answer = z.object({ v: z.number().int().min(1), git: z.boolean(), places: z.array(z.unknown()).max(mostPlaces) });

export function readPlaces(text: string): { git: boolean; places: WorktreeRow[] } | null {
  let body: unknown;
  try {
    body = JSON.parse(text);
  } catch {
    return null;
  }
  const parsed = Answer.safeParse(body);
  if (!parsed.success) return null;
  return {
    git: parsed.data.git,
    places: parsed.data.places.flatMap((item) => {
      const place = Place.safeParse(item);
      return place.success ? [place.data] : [];
    }),
  };
}

const jsonOf = (body: Buffer): unknown => {
  try {
    return JSON.parse(body.toString('utf8'));
  } catch {
    return undefined;
  }
};

export type DevicePlacesOptions = {
  routes: DeviceRoutes;
  trust: Pick<TrustStore, 'trusted'>;
  signer: () => Signer;
  settings: () => Settings['devices'];
  on: () => boolean;
  projects: () => readonly string[];
  worktrees: (folder: string) => Promise<WorktreeRow[] | null>;
  knows: (deviceId: string, folder: string) => boolean;
  log?: Log;
};

export type DevicePlacesLink = { ask(deviceId: string, folder: string): Promise<DevicePlaces>; close(): void };

const noPlaces = (state: 'refused' | 'silent' | 'off'): DevicePlaces => ({ state, git: false, places: [] });

export function openDevicePlaces(options: DevicePlacesOptions): DevicePlacesLink {
  const remove = options.routes.add({
    path: devicePlacesPath,
    methods: ['POST'],
    proof: 'signed',
    handle: async (_req, res, context) => {
      if (context.device === null) return sendJson(res, 401, { error: 'The request has no signature.' });
      const shares = sharesFor(context.device.kind, options.settings().shares, context.device.shares);
      if (!shares.sessions || !shares.control) return sendJson(res, 403, { error: 'This PC does not share Control with the Device.' });
      const parsed = DevicePlacesRequest.safeParse(jsonOf(context.body));
      if (!parsed.success) return sendJson(res, 400, { error: 'The request has a wrong form.' });
      const wanted = folderKey(parsed.data.folder);
      const project = options.projects().find((folder) => folderKey(folder) === wanted);
      if (project === undefined) return sendJson(res, 404, { error: 'This PC has no Project in this folder.' });
      const rows = await options.worktrees(project);
      sendJson(res, 200, { v: devicePlacesVersion, git: rows !== null, places: (rows ?? []).slice(0, mostPlaces) });
    },
  });
  return {
    async ask(deviceId, folder) {
      const device = options.trust.trusted(deviceId);
      if (!options.on() || device === null || device.kind !== 'pc' || device.origin === null || !options.knows(deviceId, folder)) return noPlaces('off');
      try {
        const answer = await options.signer().signedFetch(device, 'POST', devicePlacesPath, { v: devicePlacesVersion, folder }, askMs);
        const text = answer.status === 200 ? await limitedText(answer, answerLimit) : null;
        if (answer.status !== 200) await answer.body?.cancel();
        const read = text === null ? null : readPlaces(text);
        return read === null ? noPlaces(answer.status === 403 ? 'refused' : 'silent') : { state: 'ok', ...read };
      } catch (error) {
        options.log?.('device-places-failed', { device: deviceId, error: error instanceof Error ? error.name : 'error' });
        return noPlaces('silent');
      }
    },
    close: remove,
  };
}
