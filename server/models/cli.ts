import { spawn, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { env } from '../env.js';

export interface CliRunResult {
  code: number | null;
  stdout: string;
  stderr: string;
  error?: string;
}

const detection = new Map<string, { command: string | null; checkedAt: number }>();
const DETECT_TTL_MS = 60_000;

/** Resolve a CLI on PATH without a shell, using the platform's lookup tool. */
function lookup(bin: string): string | null {
  const probe = spawnSync(process.platform === 'win32' ? 'where' : 'which', [bin], {
    encoding: 'utf8',
    timeout: 5_000,
    windowsHide: true,
  });
  if (probe.status !== 0) return null;
  const first = (probe.stdout ?? '')
    .split(/\r?\n/)
    .map((line) => line.trim())
    .find(Boolean);
  return first ?? null;
}

/** Cached PATH lookup so repeated provider summaries are not a process storm. */
export function detectCommand(bin: string, maxAgeMs = DETECT_TTL_MS): string | null {
  const cached = detection.get(bin);
  if (cached && Date.now() - cached.checkedAt < maxAgeMs) return cached.command;
  const command = lookup(bin);
  detection.set(bin, { command, checkedAt: Date.now() });
  return command;
}

export function clearCommandCache(): void {
  detection.clear();
}

/**
 * Runs a local CLI. The prompt travels over stdin, never argv, so a prompt can
 * never be reinterpreted by a shell. `.cmd`/`.bat` shims on Windows need a
 * shell, which is why that path is used there — with fixed, argument-free flags.
 */
export function runCli(
  command: string,
  args: string[],
  options: { timeoutMs?: number; cwd?: string; input?: string } = {},
): Promise<CliRunResult> {
  return new Promise((resolve) => {
    let settled = false;
    const finish = (result: CliRunResult) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      resolve(result);
    };

    const child = spawn(command, args, {
      cwd: options.cwd,
      shell: process.platform === 'win32' && /\.(cmd|bat)$/i.test(command),
      windowsHide: true,
      env: process.env,
      stdio: ['pipe', 'pipe', 'pipe'],
    });

    let stdout = '';
    let stderr = '';
    const timer = setTimeout(() => {
      child.kill();
      finish({ code: null, stdout, stderr, error: `Timed out after ${options.timeoutMs ?? 60_000}ms` });
    }, options.timeoutMs ?? 60_000);

    child.stdout?.on('data', (chunk) => {
      stdout += String(chunk);
      if (stdout.length > 2_000_000) stdout = stdout.slice(-1_000_000);
    });
    child.stderr?.on('data', (chunk) => {
      stderr += String(chunk);
      if (stderr.length > 500_000) stderr = stderr.slice(-250_000);
    });
    child.on('error', (error) => finish({ code: null, stdout, stderr, error: error.message }));
    child.on('close', (code) => finish({ code, stdout, stderr }));

    if (options.input !== undefined) {
      child.stdin?.end(options.input);
    } else {
      child.stdin?.end();
    }
  });
}

/** Sandbox for CLI agent runs so their edits never touch the application code. */
export function cliSandbox(workspaceId: string): string {
  const dir = path.join(env.dataDir, 'cli-runs', workspaceId);
  fs.mkdirSync(dir, { recursive: true });
  return dir;
}

/**
 * Proves a Claude Code install is actually usable: version, then one live
 * headless prompt in a throwaway directory. The CLI exits 0 even when it is
 * signed out, so `is_error` has to be read from the JSON payload.
 */
export async function verifyClaudeCode(): Promise<{ ok: boolean; message: string }> {
  const command = detectCommand('claude', 0);
  if (!command) return { ok: false, message: 'claude is not installed or not on PATH.' };
  const cwd = path.join(os.tmpdir(), 'openbrands-claude-check');
  fs.mkdirSync(cwd, { recursive: true });
  const result = await runCli(command, ['-p', '--output-format', 'json'], {
    timeoutMs: 90_000,
    cwd,
    input: 'Reply with the single word: ok. Do not use any tools.',
  });
  if (result.code !== 0) {
    return { ok: false, message: `claude -p exited ${result.code}: ${(result.error ?? result.stderr ?? result.stdout).slice(0, 300)}` };
  }
  try {
    const parsed = JSON.parse(result.stdout) as { is_error?: boolean; result?: string; subtype?: string };
    if (parsed.is_error) {
      return { ok: false, message: `Claude Code reported: ${(parsed.result ?? parsed.subtype ?? 'error').slice(0, 200)}` };
    }
    const text = (parsed.result ?? '').trim();
    return text
      ? { ok: true, message: `Live headless prompt answered (${text.slice(0, 40)}).` }
      : { ok: false, message: 'Claude Code returned an empty reply.' };
  } catch {
    const text = cleanCliText(result.stdout);
    return text ? { ok: true, message: 'Live headless prompt answered.' } : { ok: false, message: 'Claude Code output could not be read.' };
  }
}

export async function cliVersion(bin: string): Promise<{ found: boolean; version: string; message: string }> {
  const command = detectCommand(bin, 0);
  if (!command) {
    return { found: false, version: '', message: `${bin} is not installed or not on PATH.` };
  }
  const result = await runCli(command, ['--version'], { timeoutMs: 20_000 });
  const summary = `${result.stdout}\n${result.stderr}`.trim().split(/\r?\n/).find(Boolean) ?? '';
  if (result.code !== 0) {
    return {
      found: false,
      version: '',
      message: `${bin} was found at ${command} but --version failed: ${result.error ?? result.stderr ?? `exit ${result.code}`}`.slice(0, 400),
    };
  }
  return { found: true, version: summary, message: `${bin} ${summary}`.trim() };
}

/** Strips ANSI escapes and trailing whitespace from CLI output. */
export function cleanCliText(value: string): string {
  // eslint-disable-next-line no-control-regex
  return value.replace(/\u001b\[[0-9;]*[A-Za-z]/g, '').trim();
}
