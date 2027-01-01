import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  isPublicUrl,
  MAX_API_BYTES,
  MAX_PAGE_BYTES,
  MAX_REDIRECTS,
  safeFetch,
  type SafeFetchOptions,
} from '../../src/engine/safe-fetch';
import { collectSources } from '../../src/engine/scrape';

const START = 'https://site.example/';
const PAGE: SafeFetchOptions = { maxBytes: 10, onTooLarge: 'truncate' };
const API: SafeFetchOptions = { maxBytes: 10, onTooLarge: 'reject' };

type Handler = (init: RequestInit) => Response | Promise<Response>;

/** Answers only the listed URLs; any other request fails the test. */
function stubFetch(routes: Record<string, Handler>) {
  const mock = vi.fn(async (input: string, init: RequestInit) => {
    const handler = routes[input];
    if (!handler) throw new Error(`unexpected request: ${input}`);
    return handler(init);
  });
  vi.stubGlobal('fetch', mock);
  return mock;
}

const redirect = (to: string, status = 302) => () =>
  new Response(null, { status, headers: { Location: to } });

/** Sends chunks for as long as it is read, and records whether it was stopped. */
function endless(chunk: Uint8Array, headers?: HeadersInit) {
  const state = { sent: 0, cancelled: false };
  const body = new ReadableStream<Uint8Array>({
    pull(controller) {
      state.sent += chunk.byteLength;
      controller.enqueue(chunk.slice());
    },
    cancel() {
      state.cancelled = true;
    },
  });
  return { state, response: new Response(body, { headers }) };
}

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('isPublicUrl', () => {
  it.each([
    'https://example.com/',
    'http://sub.example.co.uk:8080/path',
    'https://localhost.example.com/',
    'https://internal.example.com/',
    'https://mylocal.dev/',
    'https://10.example.com/',
    'https://münchen.example/',
  ])('allows %s', (url) => {
    expect(isPublicUrl(new URL(url))).toBe(true);
  });

  it.each([
    'ftp://example.com/',
    'file:///etc/passwd',
    'data:text/html,hi',
    'https://user@example.com/',
    'https://user:pass@example.com/',
    'http://localhost/',
    'http://LOCALHOST./',
    'http://app.localhost/',
    'http://printer.local/',
    'http://metadata.google.internal/',
    'http://metadata.google.internal./',
    'http://home.arpa/',
    'http://router.home.arpa/',
    'http://intranet/',
    'http://127.0.0.1/',
    'http://127.0.0.1./',
    'http://2130706433/',
    'http://0x7f.1/',
    'http://0177.0.0.1/',
    'http://①②⑦.0.0.1/',
    'http://0.0.0.0/',
    'http://10.0.0.1/',
    'http://172.16.0.1/',
    'http://192.168.1.1/',
    'http://169.254.169.254/latest/meta-data/',
    'http://8.8.8.8/',
    'http://[::1]/',
    'http://[fe80::1]/',
    'http://[fd00::1]/',
    'http://[::ffff:127.0.0.1]/',
  ])('blocks %s', (url) => {
    expect(isPublicUrl(new URL(url))).toBe(false);
  });
});

describe('safeFetch addresses and redirects', () => {
  it.each(['http://169.254.169.254/', 'not a url', ''])('makes no request for %j', async (url) => {
    const mock = stubFetch({});
    await expect(safeFetch(url, PAGE)).rejects.toMatchObject({ code: 'blocked-address' });
    expect(mock).not.toHaveBeenCalled();
  });

  it.each([301, 302, 303, 307, 308])('follows a %i and resolves a relative address', async (status) => {
    stubFetch({
      'https://site.example/a/b': redirect('../home', status),
      'https://site.example/home': () => new Response('hello'),
    });
    await expect(safeFetch('https://site.example/a/b', PAGE)).resolves.toEqual({
      ok: true, status: 200, url: 'https://site.example/home', text: 'hello',
    });
  });

  it.each([
    'http://127.0.0.1/',
    '//169.254.169.254/latest/meta-data/',
    'http://2130706433/',
    'http://[::1]/',
    'http://metadata.google.internal/',
    'https://user:pass@site.example/',
    'file:///etc/passwd',
    'http://',
  ])('does not follow a redirect to %s', async (target) => {
    const mock = stubFetch({ [START]: redirect(target) });
    await expect(safeFetch(START, PAGE)).rejects.toMatchObject({ code: 'blocked-address' });
    expect(mock).toHaveBeenCalledTimes(1);
  });

  it('checks every redirect, not only the first', async () => {
    const mock = stubFetch({
      [START]: redirect('https://other.example/'),
      'https://other.example/': redirect('http://10.0.0.1/'),
    });
    await expect(safeFetch(START, PAGE)).rejects.toMatchObject({ code: 'blocked-address' });
    expect(mock).toHaveBeenCalledTimes(2);
  });

  it('allows exactly the redirect limit', async () => {
    const hops = (count: number) => stubFetch({
      ...Object.fromEntries(Array.from({ length: count }, (_, i) => [
        `https://site.example/${i}`, redirect(`/${i + 1}`),
      ])),
      [`https://site.example/${count}`]: () => new Response('end'),
    });

    hops(MAX_REDIRECTS);
    await expect(safeFetch('https://site.example/0', PAGE)).resolves.toMatchObject({ text: 'end' });

    const mock = hops(MAX_REDIRECTS + 1);
    await expect(safeFetch('https://site.example/0', PAGE)).rejects.toMatchObject({ code: 'too-many-redirects' });
    expect(mock).toHaveBeenCalledTimes(MAX_REDIRECTS + 1);
  });

  it('reports a redirect without a target as a failed response', async () => {
    stubFetch({ [START]: () => new Response(null, { status: 302 }) });
    await expect(safeFetch(START, PAGE)).resolves.toMatchObject({ ok: false, status: 302 });
  });

  it('asks fetch not to follow redirects itself', async () => {
    const mock = stubFetch({ [START]: () => new Response('ok') });
    await safeFetch(START, PAGE);
    expect(mock.mock.calls[0][1].redirect).toBe('manual');
  });
});

describe('safeFetch size and time', () => {
  it('keeps a body of exactly the limit', async () => {
    for (const options of [PAGE, API]) {
      stubFetch({ [START]: () => new Response('0123456789') });
      await expect(safeFetch(START, options)).resolves.toMatchObject({ text: '0123456789' });
    }
  });

  it('cuts or refuses a body one byte over the limit', async () => {
    stubFetch({ [START]: () => new Response('0123456789X') });
    await expect(safeFetch(START, PAGE)).resolves.toMatchObject({ text: '0123456789' });
    await expect(safeFetch(START, API)).rejects.toMatchObject({ code: 'too-large' });
  });

  it.each([undefined, { 'Content-Length': '3' }])('stops an endless body with headers %j', async (headers) => {
    for (const options of [PAGE, API]) {
      const { state, response } = endless(new TextEncoder().encode('abcd'), headers);
      stubFetch({ [START]: () => response });
      const result = safeFetch(START, options);
      if (options === PAGE) await expect(result).resolves.toMatchObject({ text: 'abcdabcdab' });
      else await expect(result).rejects.toMatchObject({ code: 'too-large' });
      expect(state.cancelled).toBe(true);
      expect(state.sent).toBeLessThan(40);
    }
  });

  it('handles characters split between chunks or by the limit', async () => {
    const bytes = new TextEncoder().encode('é€é€é');
    const body = () => new ReadableStream<Uint8Array>({
      start(controller) {
        for (const byte of bytes) controller.enqueue(new Uint8Array([byte]));
        controller.close();
      },
    });
    stubFetch({ [START]: () => new Response(body()) });
    await expect(safeFetch(START, { ...PAGE, maxBytes: 50 })).resolves.toMatchObject({ text: 'é€é€é' });
    // Nine bytes end inside the second euro sign.
    await expect(safeFetch(START, { ...PAGE, maxBytes: 9 })).resolves.toMatchObject({ text: 'é€é' });
  });

  it('does not read redirect or error bodies', async () => {
    const moved = endless(new Uint8Array(4));
    const missing = endless(new Uint8Array(4));
    stubFetch({
      [START]: () => new Response(moved.response.body, { status: 302, headers: { Location: '/gone' } }),
      'https://site.example/gone': () => new Response(missing.response.body, { status: 404 }),
    });
    await expect(safeFetch(START, PAGE)).resolves.toMatchObject({ ok: false, status: 404, text: '' });
    expect(moved.state.cancelled).toBe(true);
    expect(missing.state.cancelled).toBe(true);
  });

  it('uses one deadline for all redirects and the body', async () => {
    const deadline = new AbortController();
    const timeout = vi.spyOn(AbortSignal, 'timeout').mockReturnValue(deadline.signal);
    const mock = stubFetch({
      [START]: redirect('/slow'),
      'https://site.example/slow': ({ signal }) => new Response(new ReadableStream({
        start(controller) {
          signal!.addEventListener('abort', () => controller.error(signal!.reason));
        },
      })),
    });
    const result = safeFetch(START, PAGE);
    const check = expect(result).rejects.toMatchObject({ code: 'timeout' });
    await vi.waitFor(() => expect(mock).toHaveBeenCalledTimes(2));
    deadline.abort();
    await check;
    expect(timeout).toHaveBeenCalledTimes(1);
  });

  it('passes other network errors through', async () => {
    stubFetch({ [START]: () => { throw new TypeError('connection refused'); } });
    await expect(safeFetch(START, PAGE)).rejects.toThrow('connection refused');
  });
});

describe('profile sources', () => {
  it('reads the start of a portfolio over the page limit', async () => {
    const html = `<title>Big site</title><p>React developer</p>${' '.repeat(MAX_PAGE_BYTES)}<h1>Too far</h1>`;
    stubFetch({ [START]: () => new Response(html) });
    const { sources, warnings } = await collectSources({ portfolio: START });
    expect(warnings).toEqual([]);
    expect(sources[0].title).toBe('Big site');
    expect(sources[0].text).toContain('React developer');
    expect(sources[0].text).not.toContain('Too far');
  });

  it('accepts a GitHub reply over the page limit and refuses one over the API limit', async () => {
    const reply = (size: number) => stubFetch({
      'https://api.github.com/users/octo': () => Response.json({ name: 'Octo' }),
      'https://api.github.com/users/octo/repos?per_page=100&sort=updated': () =>
        Response.json([{ name: 'app', language: 'TypeScript', padding: 'x'.repeat(size) }]),
    });
    const links = { github: 'https://github.com/octo' };

    reply(MAX_PAGE_BYTES);
    expect((await collectSources(links)).sources[0].items).toHaveLength(1);

    reply(MAX_API_BYTES);
    expect(await collectSources(links)).toEqual({
      sources: [],
      warnings: [{ source: 'github', url: links.github, reason: 'The response was too large' }],
    });
  });

  it('reports a blocked link without affecting the other sources', async () => {
    stubFetch({ [START]: () => new Response('<title>Fine</title>') });
    const { sources, warnings } = await collectSources({
      portfolio: START,
      resume: 'http://169.254.169.254/latest/meta-data/',
    });
    expect(sources.map((source) => source.source)).toEqual(['portfolio']);
    expect(warnings).toEqual([{
      source: 'resume-url',
      url: 'http://169.254.169.254/latest/meta-data/',
      reason: 'This address is not allowed',
    }]);
  });

  it('keeps the status in the message for a page that fails', async () => {
    stubFetch({ [START]: () => new Response('no', { status: 404 }) });
    expect((await collectSources({ portfolio: START })).warnings[0].reason).toBe('Fetch failed (404)');
  });
});
