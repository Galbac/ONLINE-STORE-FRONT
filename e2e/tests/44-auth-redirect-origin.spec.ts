import { test, expect } from '../helpers/test-base';

test('authentication redirects preserve the requested origin for localhost and IP addresses', async ({ playwright, baseURL }) => {
  const client = await playwright.request.newContext();
  try {
    for (const flight of [false, true]) {
      for (const hostname of ['127.0.0.1', 'localhost']) {
        for (const [path, mobile, login] of [
          ['/cart?probe=a%26b', false, '/login'],
          ['/profile/orders?status=active', false, '/login'],
          ['/admin/orders?status=pending', false, '/admin/login'],
          ['/?probe=mobile', true, '/login'],
        ] as const) {
          const target = new URL(path, baseURL);
          target.hostname = hostname;
          const response = await client.get(target.toString(), {
            maxRedirects: 0,
            headers: { ...(flight ? { RSC: '1', 'Next-Router-Prefetch': '1' } : {}), 'user-agent': mobile ? 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 Mobile/15E148 Safari/604.1' : 'Mozilla/5.0 audit desktop' },
          });
          expect(response.status()).toBe(307);
          const location = new URL(response.headers().location!, target);
          expect(location.origin).toBe(target.origin);
          expect(location.pathname).toBe(login);
          expect(location.searchParams.get('next')).toBe(target.pathname + target.search);
        }
      }
    }
  } finally {
    await client.dispose();
  }
});
