import { execFile } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { promisify } from 'node:util';
import { workerJobPayloadSchema, type WorkerJobPayload } from '../shared/schemas.js';

const execFileAsync = promisify(execFile);

export interface WorkerConfig {
  server: string;
  token: string;
  workerId: string;
  root: string;
  logs: boolean;
}

const ALLOWED_COMMANDS = new Set(['node', 'npm', 'npx', 'git', 'ffmpeg', 'ffprobe', 'tsc']);

/** Resolves a path inside the configured project root, rejecting traversal and symlink escapes. */
export function resolveInRoot(root: string, relative: string): string {
  const resolvedRoot = fs.realpathSync(path.resolve(root));
  const candidate = path.resolve(resolvedRoot, relative);
  const normalized = path.normalize(candidate);
  if (normalized !== resolvedRoot && !normalized.startsWith(resolvedRoot + path.sep)) {
    throw new Error('Path is outside the worker project root.');
  }
  if (fs.existsSync(normalized)) {
    const real = fs.realpathSync(normalized);
    if (real !== resolvedRoot && !real.startsWith(resolvedRoot + path.sep)) {
      throw new Error('Symlink resolves outside the worker project root.');
    }
    return real;
  }
  const parent = path.dirname(normalized);
  if (fs.existsSync(parent)) {
    const realParent = fs.realpathSync(parent);
    if (realParent !== resolvedRoot && !realParent.startsWith(resolvedRoot + path.sep)) {
      throw new Error('Parent directory resolves outside the worker project root.');
    }
  }
  return normalized;
}

function hostAllowed(url: URL, allowed: string[]): boolean {
  const host = url.hostname.toLowerCase();
  return allowed.some((domain) => {
    const normalized = domain.toLowerCase().trim();
    return host === normalized || host.endsWith(`.${normalized}`);
  });
}

export async function detectCapabilities(root: string): Promise<string[]> {
  const capabilities: string[] = ['filesystem', 'process'];
  try {
    await execFileAsync('ffprobe', ['-version'], { timeout: 5000 });
    capabilities.push('ffmpeg');
  } catch {
    // ffprobe not installed.
  }
  try {
    await import('@playwright/test');
    capabilities.push('playwright');
  } catch {
    // Playwright is not installed.
  }
  try {
    const browsers = path.join(process.env.LOCALAPPDATA ?? '', 'ms-playwright');
    if (process.env.LOCALAPPDATA && fs.existsSync(browsers)) capabilities.push('chromium-browser');
  } catch {
    // Ignore detection errors.
  }
  try {
    fs.accessSync(root, fs.constants.W_OK);
    capabilities.push('writable-root');
  } catch {
    // Root is not writable.
  }
  return capabilities;
}

interface PlaywrightLike {
  chromium: {
    launchPersistentContext(dir: string, options?: Record<string, unknown>): Promise<{
      newPage(): Promise<{
        goto(url: string, opts?: Record<string, unknown>): Promise<{ status(): number } | null>;
        url(): string;
        title(): Promise<string>;
        screenshot(opts?: Record<string, unknown>): Promise<Buffer>;
        evaluate<T>(fn: () => T): Promise<T>;
        content(): Promise<string>;
        close(): Promise<void>;
      }>;
      close(): Promise<void>;
    }>;
  };
}

async function loadPlaywright(): Promise<PlaywrightLike> {
  try {
    return (await import('@playwright/test')) as unknown as PlaywrightLike;
  } catch {
    try {
      return (await import('playwright')) as unknown as PlaywrightLike;
    } catch {
      throw new Error('Playwright is not installed on this worker. Run: npm install -D @playwright/test && npx playwright install chromium');
    }
  }
}

async function withBrowser<T>(root: string, fn: (page: Awaited<ReturnType<Awaited<ReturnType<PlaywrightLike['chromium']['launchPersistentContext']>>['newPage']>>) => Promise<T>): Promise<T> {
  const { chromium } = await loadPlaywright();
  const profile = path.join(root, '.openbrands-browser');
  fs.mkdirSync(profile, { recursive: true });
  const context = await chromium.launchPersistentContext(profile, { headless: true });
  try {
    const page = await context.newPage();
    return await fn(page);
  } finally {
    await context.close();
  }
}

export async function executeJob(payload: WorkerJobPayload, config: WorkerConfig): Promise<Record<string, unknown>> {
  const parsed = workerJobPayloadSchema.parse(payload);
  switch (parsed.kind) {
    case 'fs.list': {
      const target = resolveInRoot(config.root, parsed.path);
      if (!fs.existsSync(target)) throw new Error(`Path not found: ${parsed.path}`);
      return {
        path: path.relative(config.root, target),
        entries: fs.readdirSync(target, { withFileTypes: true }).slice(0, 500).map((entry) => ({
          name: entry.name,
          type: entry.isDirectory() ? 'directory' : 'file',
          size: entry.isFile() ? fs.statSync(path.join(target, entry.name)).size : null,
        })),
      };
    }
    case 'fs.read': {
      const target = resolveInRoot(config.root, parsed.path);
      const stat = fs.statSync(target);
      if (stat.size > 1_000_000) throw new Error('File exceeds the 1 MB read limit.');
      return { path: parsed.path, content: fs.readFileSync(target, 'utf8') };
    }
    case 'fs.write': {
      const target = resolveInRoot(config.root, parsed.path);
      fs.mkdirSync(path.dirname(target), { recursive: true });
      fs.writeFileSync(target, parsed.content, 'utf8');
      return { path: parsed.path, bytes: Buffer.byteLength(parsed.content) };
    }
    case 'command.run': {
      if (!ALLOWED_COMMANDS.has(parsed.command)) {
        throw new Error(`Command "${parsed.command}" is not in the worker allowlist (${Array.from(ALLOWED_COMMANDS).join(', ')}).`);
      }
      for (const arg of parsed.args) {
        if (/[;&|`$<>]/.test(arg)) throw new Error('Shell metacharacters are not allowed in command arguments.');
      }
      const { stdout, stderr } = await execFileAsync(parsed.command, parsed.args, {
        cwd: config.root,
        timeout: 120_000,
        maxBuffer: 4 * 1024 * 1024,
        windowsHide: true,
      });
      return { command: parsed.command, exitCode: 0, stdout: stdout.slice(0, 200_000), stderr: stderr.slice(0, 50_000) };
    }
    case 'browser.capture': {
      const url = new URL(parsed.url);
      if (!['http:', 'https:'].includes(url.protocol)) throw new Error('Only http(s) URLs are allowed.');
      if (!hostAllowed(url, parsed.allowedDomains)) throw new Error(`${url.hostname} is not in the allowed domain list.`);
      return await withBrowser(config.root, async (page) => {
        const response = await page.goto(url.toString(), { waitUntil: 'domcontentloaded', timeout: 45_000 });
        const finalUrl = new URL(page.url ? page.url() : url.toString());
        if (!hostAllowed(finalUrl, parsed.allowedDomains)) throw new Error(`Redirected to a disallowed host: ${finalUrl.hostname}`);
        const title = await page.title();
        const text = await page.evaluate(() => document.body?.innerText?.slice(0, 12_000) ?? '');
        let screenshotPath: string | null = null;
        if (parsed.screenshot) {
          const dir = path.join(config.root, '.openbrands-artifacts');
          fs.mkdirSync(dir, { recursive: true });
          screenshotPath = path.join(dir, `capture-${Date.now()}.png`);
          fs.writeFileSync(screenshotPath, await page.screenshot({ fullPage: false }));
        }
        return { url: finalUrl.toString(), status: response?.status() ?? 0, title, text, screenshotPath };
      });
    }
    case 'playwright.flow': {
      const url = new URL(parsed.url);
      if (!hostAllowed(url, parsed.allowedDomains)) throw new Error(`${url.hostname} is not in the allowed domain list.`);
      return await withBrowser(config.root, async (page) => {
        const consoleErrors: string[] = [];
        const pageConsole = page as unknown as { on?: (event: string, cb: (message: { type(): string; text(): string }) => void) => void };
        pageConsole.on?.('console', (message) => {
          if (message.type() === 'error') consoleErrors.push(message.text().slice(0, 500));
        });
        if (parsed.viewport === 'mobile') await (page as unknown as { setViewportSize?: (size: { width: number; height: number }) => Promise<void> }).setViewportSize?.({ width: 390, height: 844 });
        const response = await page.goto(url.toString(), { waitUntil: 'domcontentloaded', timeout: 45_000 });
        const finalUrl = new URL(page.url());
        if (!hostAllowed(finalUrl, parsed.allowedDomains)) throw new Error(`Redirected out of scope: ${finalUrl.hostname}`);
        const title = await page.title();
        const checks: Array<{ name: string; pass: boolean; detail: string }> = [];
        if (parsed.checks.includes('status')) checks.push({ name: 'status', pass: (response?.status() ?? 0) < 400, detail: `HTTP ${response?.status() ?? 0}` });
        if (parsed.checks.includes('title')) checks.push({ name: 'title', pass: title.trim().length > 0, detail: title || 'No title' });
        if (parsed.checks.includes('main_landmark')) {
          const hasMain = await page.evaluate(() => Boolean(document.querySelector('main')));
          checks.push({ name: 'main_landmark', pass: hasMain, detail: hasMain ? 'main element present' : 'No <main> landmark' });
        }
        if (parsed.checks.includes('console_errors')) {
          checks.push({ name: 'console_errors', pass: consoleErrors.length === 0, detail: consoleErrors.slice(0, 5).join(' | ') || 'No console errors' });
        }
        if (parsed.checks.includes('horizontal_overflow')) {
          const overflow = await page.evaluate(() => ({ viewport: document.documentElement.clientWidth, content: document.documentElement.scrollWidth }));
          checks.push({ name: 'horizontal_overflow', pass: overflow.content <= overflow.viewport + 2, detail: `${overflow.content}px content vs ${overflow.viewport}px viewport` });
        }
        if (parsed.checks.includes('links')) {
          const links = await page.evaluate(() => Array.from(document.querySelectorAll('a[href]')).slice(0, 100).map((anchor) => (anchor as HTMLAnchorElement).href));
          checks.push({ name: 'links', pass: links.length > 0, detail: `${links.length} links found` });
        }
        return { url: finalUrl.toString(), title, checks, consoleErrors };
      });
    }
    case 'media.probe': {
      const target = resolveInRoot(config.root, parsed.path);
      const { stdout } = await execFileAsync('ffprobe', ['-v', 'error', '-print_format', 'json', '-show_format', '-show_streams', target], { timeout: 30_000 });
      return { path: parsed.path, probe: JSON.parse(stdout) };
    }
    case 'media.review': {
      const target = resolveInRoot(config.root, parsed.path);
      const { analyseVideo } = await import('../server/lib/media.js');
      const review = await analyseVideo(target);
      return { path: parsed.path, ...review, maxRevisions: parsed.maxRevisions };
    }
    default:
      throw new Error('Unsupported job kind.');
  }
}
