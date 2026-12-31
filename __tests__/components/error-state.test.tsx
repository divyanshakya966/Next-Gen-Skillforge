import { describe, expect, it, vi } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import NotFound from '@/app/not-found';
import PageError from '@/app/error';
import GlobalError from '@/app/global-error';

function expectLandmarks(html: string) {
  expect(html.match(/<main\b/g)).toHaveLength(1);
  expect(html.match(/<h1\b/g)).toHaveLength(1);
  expect(html).toMatch(/<h1[^>]*tabindex="-1"/i);
  expect(html).toContain('href="/dashboard/"');
}

it('offers dashboard and home navigation on the static 404', () => {
  const html = renderToStaticMarkup(<NotFound />);
  expectLandmarks(html);
  expect(html).toContain('Page not found');
  expect(html).toContain('href="/"');
  expect(html).not.toContain('Try again');
});

describe.each([PageError, GlobalError])('%s', (Boundary) => {
  it('offers recovery actions and only displays the safe reference', () => {
    const error = Object.assign(new Error('private provider error'), { digest: '123456' });
    error.stack = 'private stack';
    const html = renderToStaticMarkup(<Boundary error={error} reset={vi.fn()} />);
    expectLandmarks(html);
    expect(html).toContain('Try again');
    expect(html).toContain('href="/profile/"');
    expect(html).toContain('123456');
    expect(html).not.toContain('private');
  });

  it('hides missing or malformed references', () => {
    for (const digest of [undefined, 'https://private.example/', 'a'.repeat(65)]) {
      const error = Object.assign(new Error('private'), { digest });
      const html = renderToStaticMarkup(<Boundary error={error} reset={vi.fn()} />);
      expect(html).not.toContain('Error reference');
      expect(html).not.toContain('private');
    }
  });
});
