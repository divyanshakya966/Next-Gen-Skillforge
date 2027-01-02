/**
 * The only way the analysis engine reads a profile source.
 *
 * Profile links are typed by users, so the target, every redirect, the time and
 * the size are all checked here rather than in each scraper.
 *
 * What the address check cannot see: it looks at the URL, not at DNS. A public
 * hostname can resolve to a private address, or change its answer between two
 * lookups (DNS rebinding). Looking the name up first would not help, because
 * `fetch` resolves it again. On a deployed Worker, Cloudflare refuses hostnames
 * that resolve to private, loopback or link-local addresses:
 * https://developers.cloudflare.com/workers/runtime-apis/fetch/#outbound-fetch-ip-protections
 * That protection is only documented for deployed Workers, so do not count on
 * it under `wrangler dev` or if this code is moved to another platform.
 */

/** Covers the whole request: every redirect and reading the body. */
export const FETCH_TIMEOUT_MS = 9000;
export const MAX_REDIRECTS = 5;
export const MAX_PAGE_BYTES = 1024 * 1024;
/** A full page of 100 GitHub repositories is already over 600 KB. */
export const MAX_API_BYTES = 5 * 1024 * 1024;

const HEADERS = {
  'User-Agent': 'Mozilla/5.0 (compatible; SkillforgeBot/1.0; +https://next-gen-skillforge.workers.dev)',
  Accept: 'text/html,application/xhtml+xml,application/json;q=0.9,*/*;q=0.8',
};

const REDIRECT_STATUSES = [301, 302, 303, 307, 308];
const PRIVATE_SUFFIXES = ['localhost', 'local', 'internal', 'home.arpa'];

const MESSAGES = {
  'blocked-address': 'This address is not allowed',
  'too-many-redirects': 'The site redirected too many times',
  'too-large': 'The response was too large',
  timeout: 'The site took too long to respond',
};

/** A request this module stopped. The message never includes the address. */
export class SafeFetchError extends Error {
  constructor(readonly code: keyof typeof MESSAGES) {
    super(MESSAGES[code]);
    this.name = 'SafeFetchError';
  }
}

export interface SafeFetchOptions {
  maxBytes: number;
  /** `truncate` keeps the first `maxBytes`; `reject` fails the request. */
  onTooLarge: 'truncate' | 'reject';
}

export interface SafeFetchResult {
  ok: boolean;
  status: number;
  /** Where the response came from, after any redirects. */
  url: string;
  /** Empty when `ok` is false: error pages are not read. */
  text: string;
}

/** Whether a URL is http(s) and names a public host, judging by the URL alone. */
export function isPublicUrl(url: URL): boolean {
  if (url.protocol !== 'http:' && url.protocol !== 'https:') return false;
  if (url.username || url.password) return false;

  const host = url.hostname.toLowerCase().replace(/\.$/, '');
  const labels = host.split('.');
  // Single-label names only resolve inside a network. This also covers IPv6,
  // which is always written in brackets and never contains a usable domain.
  if (labels.length < 2 || host.startsWith('[')) return false;
  // `URL` turns 2130706433, 0x7f.1 and 0177.0.0.1 into 127.0.0.1. A name that
  // ends in a number is always an IPv4 address, so public ones go too: a
  // deployed Worker cannot fetch those either.
  if (/^(\d+|0x[\da-f]*)$/.test(labels[labels.length - 1])) return false;
  return !PRIVATE_SUFFIXES.some((suffix) => host === suffix || host.endsWith(`.${suffix}`));
}

function parsePublicUrl(value: string, base?: string): string {
  let url: URL;
  try {
    url = new URL(value, base);
  } catch {
    throw new SafeFetchError('blocked-address');
  }
  if (!isPublicUrl(url)) throw new SafeFetchError('blocked-address');
  return url.toString();
}

/** Frees the connection of a response whose body is not needed. */
async function discard(response: Response): Promise<void> {
  try {
    await response.body?.cancel();
  } catch {
    // Already closed or failed, so there is nothing left to free.
  }
}

async function readText(response: Response, { maxBytes, onTooLarge }: SafeFetchOptions): Promise<string> {
  if (!response.body) return '';
  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let text = '';
  let size = 0;

  // Counted while reading: Content-Length can be missing, wrong, or describe
  // the compressed size.
  for (;;) {
    const { done, value } = await reader.read();
    if (done) return text + decoder.decode();

    const room = maxBytes - size;
    if (value.byteLength > room) {
      await reader.cancel().catch(() => undefined);
      if (onTooLarge === 'reject') throw new SafeFetchError('too-large');
      // Not flushed, so a character cut in half is dropped.
      return text + decoder.decode(value.subarray(0, room), { stream: true });
    }
    size += value.byteLength;
    text += decoder.decode(value, { stream: true });
  }
}

export async function safeFetch(input: string, options: SafeFetchOptions): Promise<SafeFetchResult> {
  const signal = AbortSignal.timeout(FETCH_TIMEOUT_MS);
  let url = parsePublicUrl(input);

  try {
    for (let redirects = 0; ; redirects += 1) {
      const response = await fetch(url, { headers: HEADERS, redirect: 'manual', signal });
      const location = REDIRECT_STATUSES.includes(response.status) && response.headers.get('Location');

      if (!location) {
        const { ok, status } = response;
        if (ok) return { ok, status, url, text: await readText(response, options) };
        await discard(response);
        return { ok, status, url, text: '' };
      }

      await discard(response);
      if (redirects === MAX_REDIRECTS) throw new SafeFetchError('too-many-redirects');
      url = parsePublicUrl(location, url);
    }
  } catch (error) {
    if (signal.aborted && !(error instanceof SafeFetchError)) throw new SafeFetchError('timeout');
    throw error;
  }
}
