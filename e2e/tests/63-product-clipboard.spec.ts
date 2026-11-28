import { test, expect } from '../helpers/test-base';

type CopyMode = 'pending' | 'native-success' | 'denied' | 'fallback-success' | 'fallback-throws' | 'missing-native';
type CopyHarness = Window & {
  __copyMode: CopyMode;
  __copiedValue: string;
  __resolveCopy?: () => void;
};

test.use({ serviceWorkers: 'block' });

test('article copy reports success only after copying and offers a selectable value when clipboard access fails', async ({ page, context, baseURL, consoleErrors }, testInfo) => {
  test.setTimeout(60_000);
  const login = await page.request.post('/api/auth/login', { data: { login: '+79990000003', password: 'StrongPassword123' } });
  expect(login.status()).toBe(200);
  const token = (await login.json()).access_token as string;
  await context.addCookies([{ name: 'access_token', value: token, url: new URL(baseURL!).origin }]);
  const response = await page.request.get('/api/products?limit=1');
  expect(response.status()).toBe(200);
  const product = (await response.json()).items[0];
  await context.addInitScript((token: string) => {
    localStorage.setItem('access_token', token);
    localStorage.setItem('pobeda_cookie_consent', 'accepted');
    localStorage.setItem('pwa_dismissed', String(Date.now()));
    const state = window as unknown as CopyHarness;
    state.__copyMode = 'pending';
    state.__copiedValue = '';
    const clipboard = { writeText: (text: string): Promise<void> => {
      if (state.__copyMode === 'pending') return new Promise(resolve => {
        state.__resolveCopy = () => { state.__copiedValue = text; resolve(); };
      });
      if (state.__copyMode === 'native-success') { state.__copiedValue = text; return Promise.resolve(); }
      return Promise.reject(new DOMException('Clipboard access denied', 'NotAllowedError'));
    } };
    Object.defineProperty(navigator, 'clipboard', { configurable: true, get: () => state.__copyMode === 'missing-native' ? undefined : clipboard });
    document.execCommand = command => {
      if (command !== 'copy') return false;
      if (state.__copyMode === 'fallback-throws') throw new Error('Legacy clipboard denied');
      if (!['fallback-success', 'missing-native'].includes(state.__copyMode)) return false;
      state.__copiedValue = [...document.querySelectorAll('textarea')].at(-1)?.value ?? '';
      return true;
    };
  }, token);
  const setMode = (mode: CopyMode) => page.evaluate(mode => {
    const state = window as unknown as CopyHarness;
    state.__copyMode = mode;
    state.__copiedValue = '';
  }, mode);
  for (const width of [390, 768, 1440]) {
    await page.goto(`/product/${product.slug}`);
    await page.setViewportSize({ width, height: 1000 });
    const button = page.getByRole('button', { name: /^Скопировать артикул / });
    await expect(button).toBeVisible();
    const article = (await button.getAttribute('aria-label'))!.replace('Скопировать артикул ', '');
    const root = button.locator('..');
    await setMode('pending');
    await button.click();
    expect(await root.getByText('Скопировано!', { exact: true }).count()).toBe(0);
    await expect(button).toBeDisabled();
    await page.evaluate(() => (window as unknown as CopyHarness).__resolveCopy?.());
    await expect(root.getByText('Скопировано!', { exact: true })).toBeVisible();
    expect(await page.evaluate(() => (window as unknown as CopyHarness).__copiedValue)).toBe(article);
    for (const mode of ['denied', 'fallback-throws'] as const) {
      await setMode(mode);
      await button.click();
      await expect(root.getByRole('alert')).toContainText('Не удалось скопировать');
      await expect(root.getByText('Скопировано!', { exact: true })).toHaveCount(0);
      const manual = root.getByRole('textbox', { name: 'Артикул для ручного копирования' });
      await expect(manual).toBeVisible();
      await expect(manual).toHaveValue(article);
      await manual.focus();
      expect(await manual.evaluate(element => {
        const input = element as HTMLInputElement;
        return input.selectionStart === 0 && input.selectionEnd === input.value.length;
      })).toBe(true);
      expect(await page.locator('textarea[readonly]').count()).toBe(0);
      await page.screenshot({ path: testInfo.outputPath(`${width}-${mode}.png`), fullPage: true });
    }
    for (const mode of ['native-success', 'fallback-success', 'missing-native'] as const) {
      await setMode(mode);
      await button.click();
      await expect(root.getByText('Скопировано!', { exact: true })).toBeVisible();
      await expect(root.getByRole('alert')).toHaveCount(0);
      expect(await page.evaluate(() => (window as unknown as CopyHarness).__copiedValue)).toBe(article);
      expect(await page.locator('textarea[readonly]').count()).toBe(0);
    }
    expect(await root.evaluate(element => element.getBoundingClientRect().right <= innerWidth + 1)).toBe(true);
    await page.waitForLoadState('networkidle');
  }
  expect(consoleErrors.errors).toEqual([]);
});
