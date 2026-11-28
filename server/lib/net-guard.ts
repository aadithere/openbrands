import dns from 'node:dns/promises';
import net from 'node:net';
import { HttpError } from './errors.js';

const BLOCKED_HOSTNAMES = new Set(['localhost', 'localhost.localdomain', 'metadata.google.internal', 'instance-data']);

function isPrivateAddress(address: string): boolean {
  if (net.isIPv4(address)) {
    const [a, b] = address.split('.').map(Number);
    if (a === 10 || a === 127 || a === 0) return true;
    if (a === 169 && b === 254) return true;
    if (a === 172 && b >= 16 && b <= 31) return true;
    if (a === 192 && b === 168) return true;
    if (a === 100 && b >= 64 && b <= 127) return true;
    if (a >= 224) return true;
    return false;
  }
  if (net.isIPv6(address)) {
    const normalized = address.toLowerCase();
    if (normalized === '::1' || normalized === '::') return true;
    if (normalized.startsWith('fc') || normalized.startsWith('fd') || normalized.startsWith('fe80')) return true;
    if (normalized.startsWith('::ffff:')) return isPrivateAddress(normalized.slice(7));
    return false;
  }
  return true;
}

/**
 * Blocks SSRF targets before a research/browser request is made: non-HTTP
 * protocols, loopback, link-local, private ranges and DNS names resolving to them.
 */
export async function assertPublicHttpUrl(raw: string): Promise<URL> {
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    throw new HttpError(400, 'Invalid URL.', 'invalid_url');
  }
  if (!['http:', 'https:'].includes(url.protocol)) {
    throw new HttpError(400, 'Only http and https URLs are allowed.', 'invalid_url');
  }
  if (url.username || url.password) {
    throw new HttpError(400, 'URLs with embedded credentials are not allowed.', 'invalid_url');
  }
  const hostname = url.hostname.toLowerCase();
  if (BLOCKED_HOSTNAMES.has(hostname)) throw new HttpError(400, 'This host is not reachable from research tools.', 'blocked_host');
  if (net.isIP(hostname)) {
    if (isPrivateAddress(hostname)) throw new HttpError(400, 'Private network addresses are blocked.', 'blocked_host');
    return url;
  }
  let records: Array<{ address: string }>;
  try {
    records = await dns.lookup(hostname, { all: true });
  } catch {
    throw new HttpError(400, `Could not resolve ${hostname}.`, 'dns_failure');
  }
  if (records.length === 0) throw new HttpError(400, `Could not resolve ${hostname}.`, 'dns_failure');
  for (const record of records) {
    if (isPrivateAddress(record.address)) {
      throw new HttpError(400, 'This host resolves to a private network address and is blocked.', 'blocked_host');
    }
  }
  return url;
}

/** Validates every redirect hop against the same public-host policy. */
export async function fetchPublicPage(raw: string, maxHops = 3): Promise<{ url: string; status: number; contentType: string; body: string }> {
  let current = await assertPublicHttpUrl(raw);
  for (let hop = 0; hop <= maxHops; hop += 1) {
    const response = await fetch(current, {
      redirect: 'manual',
      headers: { 'user-agent': 'OpenBrandsResearch/0.1 (+local owner-approved research)' },
      signal: AbortSignal.timeout(20_000),
    });
    if ([301, 302, 303, 307, 308].includes(response.status)) {
      const location = response.headers.get('location');
      if (!location) throw new HttpError(400, 'Redirect without a location header.', 'bad_redirect');
      current = await assertPublicHttpUrl(new URL(location, current).toString());
      continue;
    }
    const contentType = response.headers.get('content-type') ?? '';
    const buffer = await response.arrayBuffer();
    const body = Buffer.from(buffer).subarray(0, 400_000).toString('utf8');
    return { url: current.toString(), status: response.status, contentType, body };
  }
  throw new HttpError(400, 'Too many redirects.', 'bad_redirect');
}
