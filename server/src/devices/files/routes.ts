import type http from 'node:http';
import { pipeline } from 'node:stream/promises';
import type { Log } from '@harness/protocol/log';
import { isJobId } from '@harness/protocol/phone-files';
import { apiHeaders, bodyLimit, closeAfter, sendJson, type DeviceRoutes } from '../listener.ts';
import { sendSigned } from '../signed-answer.ts';
import { signedHeaders } from '../signed.ts';
import type { Device } from '../trust.ts';
import type { Claim, OpenJob, PhoneJobs } from './jobs.ts';

export const filePaths = { next: '/device/files/next', result: '/device/files/result', upload: '/device/files/upload', download: '/device/files/download' } as const;

export const listBodyLimit = 8 * 1024 * 1024;

const deleteBodyLimit = 1024 * 1024;

const notPhone = { error: 'Only a paired phone can do file jobs.' };

const jobIdOf = (req: http.IncomingMessage, path: string): string | null => {
  const pathname = (req.url ?? '').split('?')[0] ?? '';
  const id = pathname.startsWith(`${path}/`) ? pathname.slice(path.length + 1) : '';
  return isJobId(id) ? id : null;
};

const jsonOf = (body: Buffer): unknown => {
  try {
    return JSON.parse(body.toString('utf8'));
  } catch {
    return undefined;
  }
};

const settled = (): Promise<void> => new Promise((resolve) => setImmediate(resolve));

export function addFileRoutes(options: { routes: DeviceRoutes; jobs: PhoneJobs; sign: (text: string) => string; log: Log }): () => void {
  const { jobs, log } = options;
  const phone = (device: Device | null, res: http.ServerResponse): device is Device => {
    if (device?.kind === 'phone') return true;
    sendJson(res, 403, notPhone);
    return false;
  };
  const giveJobs = async (req: http.IncomingMessage, res: http.ServerResponse, device: Device): Promise<void> => {
    await settled();
    if (!res.destroyed) sendSigned(req, res, { deviceId: device.deviceId, sign: options.sign }, { jobs: jobs.next(device.deviceId) });
  };
  const refused = (res: http.ServerResponse, claim: Extract<Claim, { ok: false }>, path: string): void => {
    log('phone-job-refused', { path, status: claim.status });
    sendJson(res, claim.status, { error: claim.error });
  };
  const claimed = (req: http.IncomingMessage, path: string, take: (id: string) => Claim): Claim => {
    const id = jobIdOf(req, path);
    return id === null ? { ok: false, status: 404, error: 'This job is unknown, done, or stopped.' } : take(id);
  };
  const failed = (job: OpenJob, error: unknown): void => {
    if (['ECONNRESET', 'ERR_STREAM_PREMATURE_CLOSE', 'EPIPE'].includes((error as NodeJS.ErrnoException).code ?? '')) return job.cut();
    job.end = null;
    job.fail(error instanceof Error ? error : new Error(String(error)));
  };
  const removers = [
    options.routes.add({
      path: filePaths.next,
      methods: ['POST'],
      proof: 'signed',
      handle: async (req, res, { device }) => {
        if (phone(device, res)) await giveJobs(req, res, device);
      },
    }),
    options.routes.add({
      path: filePaths.result,
      prefix: true,
      methods: ['POST'],
      proof: 'signed',
      limit(req) {
        const id = jobIdOf(req, filePaths.result);
        const claim = id === null ? null : jobs.find(String(req.headers[signedHeaders.device]), id);
        const op = claim?.ok === true ? claim.job.request.op : null;
        return op === 'list' ? listBodyLimit : op === 'delete' ? deleteBodyLimit : bodyLimit;
      },
      handle: async (req, res, { device, body }) => {
        if (!phone(device, res)) return;
        const claim = claimed(req, filePaths.result, (id) => jobs.find(device.deviceId, id));
        if (!claim.ok) return refused(res, claim, filePaths.result);
        if (!jobs.finish(claim.job, jsonOf(body))) log('phone-job-unread', { op: claim.job.request.op });
        await giveJobs(req, res, device);
      },
    }),
    options.routes.add({
      path: filePaths.upload,
      prefix: true,
      methods: ['POST'],
      proof: 'stream',
      handle: async (req, res, { device }) => {
        if (!phone(device, res)) return closeAfter(req, res);
        const claim = claimed(req, filePaths.upload, (id) => jobs.stream(device.deviceId, id, 'read'));
        if (!claim.ok) {
          refused(res, claim, filePaths.upload);
          return closeAfter(req, res);
        }
        const { job } = claim;
        const given = req.headers['content-length'];
        const size = given !== undefined && /^\d{1,15}$/.test(given) ? Number(given) : null;
        const receive = job.options.receive;
        if (size === null || receive === undefined) {
          failed(job, new Error('The phone gave no size of the file.'));
          sendJson(res, 411, { error: 'The size of the content is missing.' });
          return closeAfter(req, res);
        }
        job.end = () => req.destroy();
        try {
          await receive(req, size, (bytes) => {
            job.touch();
            job.options.progress?.(bytes);
          });
        } catch (error) {
          failed(job, error);
          return req.readableEnded ? giveJobs(req, res, device) : void res.destroy();
        }
        job.end = null;
        job.settle({ ok: true });
        await giveJobs(req, res, device);
      },
    }),
    options.routes.add({
      path: filePaths.download,
      prefix: true,
      methods: ['GET'],
      proof: 'signed',
      handle: async (req, res, { device }) => {
        if (!phone(device, res)) return;
        const claim = claimed(req, filePaths.download, (id) => jobs.stream(device.deviceId, id, 'write'));
        if (!claim.ok) return refused(res, claim, filePaths.download);
        const { job } = claim;
        try {
          if (job.options.give === undefined) throw new Error('This job has no content.');
          job.end = () => res.destroy();
          const { size, body } = await job.options.give();
          job.end = () => {
            body.destroy();
            res.destroy();
          };
          if (res.destroyed) {
            body.destroy();
            return job.cut();
          }
          res.writeHead(200, { ...apiHeaders(), 'Content-Type': 'application/octet-stream', 'Content-Length': size });
          let sent = 0;
          await pipeline(
            body,
            async function* (source: AsyncIterable<Buffer>) {
              for await (const chunk of source) {
                sent += chunk.length;
                job.touch();
                job.options.progress?.(chunk.length);
                yield chunk;
              }
              if (sent !== size) throw new Error('The file changed during the transfer.');
            },
            res,
          );
          job.touch();
        } catch (error) {
          failed(job, error);
          if (res.headersSent) res.destroy();
          else sendJson(res, 410, { error: 'The PC cannot give this file.' });
        }
      },
    }),
  ];
  return () => {
    for (const remove of removers) remove();
  };
}
