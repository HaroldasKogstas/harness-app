import { execFile } from 'node:child_process';
import path from 'node:path';
import { z } from 'zod';
import { devicePublicPort, type TailnetProblem } from '@harness/protocol/devices';

export type RunResult = { code: number | null; stdout: string; stderr: string; missing: boolean };

export type TailscaleRun = (args: string[], timeoutMs: number) => Promise<RunResult>;

export type TailnetNode = { name: string; host: string | null; os: string; online: boolean; lastSeen: number | null; addresses: string[]; tagged: boolean; mine: boolean };

export type TailnetStatus = { installed: boolean; running: boolean; https: boolean; self: TailnetNode | null; owner: string | null; peers: TailnetNode[]; problem: TailnetProblem | null };

export type Unserved = { removed: boolean; error: string | null };

export type Tailscale = {
  fake: boolean;
  status(): Promise<TailnetStatus>;
  serve(localPort: number): Promise<string | null>;
  unserve(localPort: number): Promise<Unserved>;
  origin(status: TailnetStatus, localPort: number): string | null;
};

const Fields = z.record(z.string().max(100), z.unknown());

const ServeConfig = z.object({
  TCP: z.record(z.string().max(10), Fields).nullable().optional(),
  Web: z.record(z.string().max(400), z.object({ Handlers: z.record(z.string().max(2000), Fields).nullable().optional() })).nullable().optional(),
});

export function serveEntry(text: string, localPort: number): 'none' | 'ours' | 'other' | null {
  let parsed: z.infer<typeof ServeConfig>;
  try {
    const result = ServeConfig.safeParse(JSON.parse(text));
    if (!result.success) return null;
    parsed = result.data;
  } catch {
    return null;
  }
  const port = String(devicePublicPort);
  const tcp = parsed.TCP?.[port];
  const webs = Object.entries(parsed.Web ?? {}).filter(([hostPort]) => hostPort.endsWith(`:${port}`));
  if (tcp === undefined && webs.length === 0) return 'none';
  const handlers = webs.flatMap(([, web]) => Object.entries(web.Handlers ?? {}));
  const [mount, handler] = handlers[0] ?? [];
  const tcpOurs = tcp !== undefined && tcp.HTTPS === true && Object.keys(tcp).length === 1;
  const handlerOurs = handlers.length === 1 && mount === '/' && handler?.Proxy === `http://127.0.0.1:${localPort}` && Object.keys(handler).length === 1;
  return tcpOurs && webs.length === 1 && handlerOurs ? 'ours' : 'other';
}

const Node = z.object({
  HostName: z.string().max(300).catch(''),
  DNSName: z.string().max(300).catch(''),
  OS: z.string().max(60).catch(''),
  Online: z.boolean().catch(false),
  LastSeen: z.string().max(60).optional().catch(undefined),
  TailscaleIPs: z.array(z.string().max(60)).max(16).nullable().catch(null),
  Tags: z.array(z.string().max(200)).max(64).nullable().optional().catch(null),
  UserID: z.number().optional().catch(undefined),
});

const Status = z.object({
  BackendState: z.string().max(60).catch(''),
  CertDomains: z.array(z.string().max(300)).max(64).nullable().optional().catch(null),
  Self: Node.nullable().optional().catch(null),
  Peer: z.record(z.string().max(200), Node).nullable().optional().catch(null),
  User: z.record(z.string().max(40), z.object({ LoginName: z.string().max(300).catch('') })).nullable().optional().catch(null),
});

export const tailscaleExe = (programFiles: string = process.env.ProgramFiles ?? 'C:\\Program Files'): string => path.join(programFiles, 'Tailscale', 'tailscale.exe');

export function tailscaleRunner(exe: string = tailscaleExe()): TailscaleRun {
  return (args, timeoutMs) =>
    new Promise((resolve) => {
      execFile(exe, args, { windowsHide: true, timeout: timeoutMs, maxBuffer: 8 * 1024 * 1024 }, (error, stdout, stderr) => {
        const code = error === null ? 0 : typeof (error as { code?: unknown }).code === 'number' ? ((error as { code: number }).code ?? null) : null;
        resolve({ code, stdout: String(stdout), stderr: String(stderr), missing: (error as { code?: unknown } | null)?.code === 'ENOENT' });
      });
    });
}

const hostOf = (dnsName: string): string | null => {
  const host = dnsName.replace(/\.$/, '').toLowerCase();
  return /^[a-z0-9-]+(\.[a-z0-9-]+)+$/.test(host) ? host : null;
};

function nodeOf(node: z.infer<typeof Node>, user: number | undefined): TailnetNode {
  const host = hostOf(node.DNSName);
  const lastSeen = node.LastSeen === undefined ? Number.NaN : Date.parse(node.LastSeen);
  return {
    name: host?.split('.')[0] ?? node.HostName,
    host,
    os: node.OS,
    online: node.Online,
    lastSeen: Number.isFinite(lastSeen) && lastSeen > 0 ? lastSeen : null,
    addresses: node.TailscaleIPs ?? [],
    tagged: (node.Tags ?? []).length > 0,
    mine: user !== undefined && node.UserID === user,
  };
}

export function parseStatus(text: string): TailnetStatus {
  let parsed: z.infer<typeof Status>;
  try {
    const result = Status.safeParse(JSON.parse(text));
    if (!result.success) return { installed: true, running: false, https: false, self: null, owner: null, peers: [], problem: 'error' };
    parsed = result.data;
  } catch {
    return { installed: true, running: false, https: false, self: null, owner: null, peers: [], problem: 'error' };
  }
  const owner = parsed.Self?.UserID === undefined ? null : parsed.User?.[String(parsed.Self.UserID)]?.LoginName || null;
  const running = parsed.BackendState === 'Running';
  const https = (parsed.CertDomains ?? []).length > 0;
  const problem: TailnetProblem | null = parsed.BackendState === 'NeedsLogin' || parsed.BackendState === 'NeedsMachineAuth' ? 'logged-out' : !running ? 'not-running' : !https ? 'no-https' : null;
  return {
    installed: true,
    running,
    https,
    self: parsed.Self === null || parsed.Self === undefined ? null : nodeOf(parsed.Self, parsed.Self.UserID),
    owner,
    peers: Object.values(parsed.Peer ?? {}).map((node) => nodeOf(node, parsed.Self?.UserID)),
    problem,
  };
}

export function createTailscale(run: TailscaleRun = tailscaleRunner()): Tailscale {
  const failure = (result: RunResult): string | null => (result.code === 0 ? null : result.missing ? 'Tailscale is not installed.' : (result.stderr.trim() || result.stdout.trim() || 'Tailscale refused the call.').slice(0, 300));
  return {
    fake: false,
    async status() {
      const result = await run(['status', '--json'], 10_000);
      if (result.missing) return { installed: false, running: false, https: false, self: null, owner: null, peers: [], problem: 'not-installed' };
      if (result.stdout.trim() === '') return { installed: true, running: false, https: false, self: null, owner: null, peers: [], problem: 'not-running' };
      return parseStatus(result.stdout);
    },
    async serve(localPort) {
      return failure(await run(['serve', '--bg', '--yes', `--https=${devicePublicPort}`, `http://127.0.0.1:${localPort}`], 60_000));
    },
    async unserve(localPort) {
      const status = await run(['serve', 'status', '--json'], 10_000);
      if (status.missing) return { removed: false, error: null };
      if (status.code !== 0) return { removed: false, error: failure(status) };
      const entry = serveEntry(status.stdout, localPort);
      if (entry === null) return { removed: false, error: 'The serve status of Tailscale cannot be read.' };
      if (entry !== 'ours') return { removed: false, error: null };
      const error = failure(await run(['serve', `--https=${devicePublicPort}`, 'off'], 30_000));
      return { removed: error === null, error };
    },
    origin(status) {
      return status.running && status.https && status.self?.host != null ? `https://${status.self.host}:${devicePublicPort}` : null;
    },
  };
}

export function fakeTailscale(): Tailscale {
  return {
    fake: true,
    status: async () => ({ installed: true, running: true, https: true, self: { name: 'test-device', host: null, os: 'windows', online: true, lastSeen: null, addresses: ['127.0.0.1'], tagged: false, mine: true }, owner: null, peers: [], problem: null }),
    serve: async () => null,
    unserve: async () => ({ removed: false, error: null }),
    origin: (_status, localPort) => `http://127.0.0.1:${localPort}`,
  };
}
