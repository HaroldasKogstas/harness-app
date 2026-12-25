import { z } from 'zod';
import { RemoteFolder, sharesFor } from '@harness/protocol/devices';
import type { WorktreeRow } from '@harness/protocol/launch';
import { folderKey } from '@harness/protocol/project-join';
import type { Settings } from '@harness/protocol/settings';
import { sendJson, type DeviceRoutes } from './listener.ts';

export const devicePlacesPath = '/device/places';

const devicePlacesVersion = 1;

const mostPlaces = 200;

const DevicePlacesRequest = z.object({ v: z.number().int().min(1), folder: RemoteFolder });

const jsonOf = (body: Buffer): unknown => {
  try {
    return JSON.parse(body.toString('utf8'));
  } catch {
    return undefined;
  }
};

export type DevicePlacesOptions = {
  routes: DeviceRoutes;
  settings: () => Settings['devices'];
  projects: () => readonly string[];
  worktrees: (folder: string) => Promise<WorktreeRow[] | null>;
};

export function openDevicePlaces(options: DevicePlacesOptions): void {
  options.routes.add({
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
}
