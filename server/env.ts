import path from 'node:path';

function validPort(value: string | undefined): number {
  const parsed = Number(value ?? 8787);
  return Number.isInteger(parsed) && parsed > 0 && parsed < 65536 ? parsed : 8787;
}

function bool(value: string | undefined, fallback: boolean): boolean {
  if (value === undefined) return fallback;
  return ['1', 'true', 'yes', 'on'].includes(value.toLowerCase());
}

export const env = {
  nodeEnv: process.env.NODE_ENV ?? 'development',
  port: validPort(process.env.PORT),
  host: process.env.HOST ?? '127.0.0.1',
  dataDir: path.resolve(process.env.OPENBRANDS_DATA_DIR ?? path.join(process.cwd(), 'data')),
  dbPath: process.env.OPENBRANDS_DB_PATH ?? '',
  publicOrigin: process.env.OPENBRANDS_PUBLIC_ORIGIN ?? 'http://127.0.0.1:5173',
  /** Local single-owner mode is the default for a Windows-first install. */
  localMode: bool(process.env.OPENBRANDS_LOCAL_MODE, true),
  /** Optional Supabase JWT verification. Without it the local owner session is used. */
  supabaseUrl: process.env.SUPABASE_URL ?? '',
  supabaseJwtSecret: process.env.SUPABASE_JWT_SECRET ?? '',
  supabaseJwtAudience: process.env.SUPABASE_JWT_AUDIENCE ?? 'authenticated',
  masterKey: process.env.OPENBRANDS_MASTER_KEY ?? '',
  runnerEnabled: bool(process.env.OPENBRANDS_RUNNER, true),
  runnerIntervalMs: Number(process.env.OPENBRANDS_RUNNER_INTERVAL_MS ?? 1200),
  workerJobLeaseSeconds: Number(process.env.OPENBRANDS_WORKER_LEASE_SECONDS ?? 120),
  taskLeaseSeconds: Number(process.env.OPENBRANDS_TASK_LEASE_SECONDS ?? 300),
  maxTaskAttempts: Number(process.env.OPENBRANDS_MAX_TASK_ATTEMPTS ?? 3),
};

export function resolvedDbPath(): string {
  return env.dbPath || path.join(env.dataDir, 'openbrands.db');
}
