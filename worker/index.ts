/**
 * OpenBrands local worker.
 *
 * Connects outbound to the control plane with a paired token. There is no
 * inbound listener, no remote shell and no arbitrary command execution: every
 * job is validated against the shared schema and the command allowlist.
 */
import 'dotenv/config';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { detectCapabilities, executeJob, resolveInRoot } from './tools.js';
import { workerJobPayloadSchema } from '../shared/schemas.js';

interface Config {
  server: string;
  token: string;
  workerId: string;
  root: string;
}

function configPath(): string {
  if (process.env.OPENBRANDS_WORKER_CONFIG) return path.resolve(process.env.OPENBRANDS_WORKER_CONFIG);
  const base = process.env.APPDATA ?? path.join(os.homedir(), '.config');
  return path.join(base, 'OpenBrands', 'worker.json');
}

function loadConfig(): Config {
  const file = configPath();
  if (!fs.existsSync(file)) throw new Error(`No worker configuration at ${file}. Run the pair command first.`);
  return JSON.parse(fs.readFileSync(file, 'utf8')) as Config;
}

function saveConfig(config: Config): void {
  const file = configPath();
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, JSON.stringify(config, null, 2), { mode: 0o600 });
  console.log(`Worker credentials saved to ${file}`);
}

async function api<T>(config: Config, route: string, body?: unknown): Promise<{ status: number; data: T | null }> {
  const response = await fetch(`${config.server}${route}`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', authorization: `Bearer ${config.token}` },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  if (response.status === 204) return { status: 204, data: null };
  const text = await response.text();
  return { status: response.status, data: text ? (JSON.parse(text) as T) : null };
}

async function pair(args: string[]): Promise<void> {
  const get = (flag: string): string | undefined => {
    const index = args.indexOf(flag);
    return index >= 0 ? args[index + 1] : undefined;
  };
  const server = (get('--server') ?? process.env.OPENBRANDS_SERVER ?? 'http://127.0.0.1:8787').replace(/\/$/, '');
  const code = get('--code');
  const name = get('--name') ?? os.hostname();
  const root = path.resolve(get('--root') ?? process.cwd());
  if (!code) throw new Error('Provide --code from Settings → Local worker in OpenBrands.');
  if (!fs.existsSync(root)) throw new Error(`Project root does not exist: ${root}`);
  const capabilities = await detectCapabilities(root);
  const response = await fetch(`${server}/api/workers/pair`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ code, name, platform: `${process.platform}-${process.arch}`, version: '0.2.0', capabilities }),
  });
  const body = await response.json() as { workerId?: string; token?: string; error?: string };
  if (!response.ok || !body.token) throw new Error(`Pairing failed: ${body.error ?? response.status}`);
  saveConfig({ server, token: body.token, workerId: body.workerId!, root });
  console.log(`Paired worker ${body.workerId}`);
  console.log(`Root: ${root}`);
  console.log(`Capabilities: ${capabilities.join(', ')}`);
  console.log('Start it with: npm run worker:run');
}

async function run(): Promise<void> {
  const config = loadConfig();
  const capabilities = await detectCapabilities(config.root);
  resolveInRoot(config.root, '.');
  console.log(`OpenBrands worker ${config.workerId} connected to ${config.server}`);
  console.log(`Root: ${config.root}`);
  console.log(`Capabilities: ${capabilities.join(', ')}`);

  let stopping = false;
  process.on('SIGINT', () => {
    stopping = true;
    console.log('Stopping worker.');
    process.exit(0);
  });

  const heartbeat = setInterval(async () => {
    try {
      const result = await api(config, '/api/workers/heartbeat');
      if (result.status === 401 || result.status === 403) {
        console.error('Worker credentials rejected. Pair again.');
        process.exit(1);
      }
    } catch (error) {
      console.warn('Heartbeat failed:', (error as Error).message);
    }
  }, 25_000);
  heartbeat.unref?.();

  while (!stopping) {
    try {
      const claimed = await api<{ job: { id: string; kind: string; payload: unknown } }>(config, '/api/workers/claim');
      if (claimed.status === 401 || claimed.status === 403) {
        console.error('Worker is no longer authorised (revoked or invalid). Exiting.');
        process.exit(1);
      }
      if (!claimed.data?.job) {
        await new Promise((resolve) => setTimeout(resolve, 2000));
        continue;
      }
      const job = claimed.data.job;
      console.log(`[job ${job.id}] ${job.kind}`);
      const logs: string[] = [];
      try {
        const payload = workerJobPayloadSchema.parse(job.payload);
        const result = await executeJob(payload, { ...config, logs: true });
        await api(config, `/api/workers/jobs/${job.id}/complete`, { result, logs });
        console.log(`[job ${job.id}] completed`);
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        console.error(`[job ${job.id}] failed: ${message}`);
        await api(config, `/api/workers/jobs/${job.id}/complete`, { error: message, logs });
      }
    } catch (error) {
      console.warn('Claim loop error:', (error as Error).message);
      await new Promise((resolve) => setTimeout(resolve, 5000));
    }
  }
}

const [, , command, ...rest] = process.argv;
if (command === 'pair') {
  pair(rest).catch((error) => {
    console.error(error.message);
    process.exit(1);
  });
} else if (command === 'run') {
  run().catch((error) => {
    console.error(error.message);
    process.exit(1);
  });
} else {
  console.log('Usage: worker pair --server http://127.0.0.1:8787 --code CODE --root C:/path/to/projects');
  console.log('       worker run');
}
