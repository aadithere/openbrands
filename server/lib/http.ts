export interface HttpResult<T = unknown> {
  ok: boolean;
  status: number;
  data: T | null;
  error?: string;
  headers: Headers;
}

export async function httpJson<T = unknown>(
  url: string,
  init: RequestInit = {},
  timeoutMs = 20_000,
): Promise<HttpResult<T>> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const response = await fetch(url, { ...init, signal: controller.signal });
    const text = await response.text();
    let data: unknown = null;
    if (text) {
      try {
        data = JSON.parse(text);
      } catch {
        data = text;
      }
    }
    return {
      ok: response.ok,
      status: response.status,
      data: data as T,
      headers: response.headers,
      error: response.ok ? undefined : typeof data === 'string' ? data.slice(0, 500) : JSON.stringify(data).slice(0, 500),
    };
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    return { ok: false, status: 0, data: null, headers: new Headers(), error: message };
  } finally {
    clearTimeout(timer);
  }
}

export function describeHttpFailure(result: HttpResult, provider: string): string {
  if (result.status === 0) return `${provider} could not be reached: ${result.error ?? 'network error'}.`;
  if (result.status === 401 || result.status === 403) return `${provider} rejected the credentials (HTTP ${result.status}). Check the key and its scopes.`;
  if (result.status === 402) return `${provider} reports a billing or plan restriction (HTTP 402).`;
  if (result.status === 404) return `${provider} endpoint not available for this account (HTTP 404).`;
  if (result.status === 429) return `${provider} rate limit or quota reached (HTTP 429).`;
  return `${provider} returned HTTP ${result.status}: ${result.error ?? 'unknown error'}`;
}
