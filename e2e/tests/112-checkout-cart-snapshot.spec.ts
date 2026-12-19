import { test, expect } from '../helpers/test-base';

test.use({ serviceWorkers: 'block' });

for (const state of ['empty', 'sold-out', 'mixed'] as const) {
  test('checkout totals follow the actual orderable items for a ' + state + ' cart', async ({ customer, consoleErrors }, testInfo) => {
    const { page } = customer;
    const available = { id: 8801, product_id: 8801, name: 'Доступный товар', quantity: '1', unit: 'шт', price: '1500', total_price: '1500', final_price: '1500', stock_quantity: '4', is_available: true };
    const unavailable = { ...available, id: 8802, product_id: 8802, name: 'Распроданный товар', final_price: '0', total_price: '0', is_available: false, stock_quantity: '0' };
    const amount = state === 'mixed' ? '1500' : '0';
    const cart = {
      id: 8800, items: state === 'empty' ? [] : state === 'sold-out' ? [unavailable] : [available, unavailable],
      items_count: state === 'empty' ? 0 : state === 'mixed' ? 2 : 1, total_quantity: state === 'mixed' ? '1' : '0',
      subtotal: amount, final_price: amount, promo_code: null, delivery_price: null,
      promo_discount_amount: '0', discount_amount: '0', warnings: [],
    };
    const quotes: number[] = [];
    let orders = 0, slots = 0;
    await page.route(url => url.pathname === '/api/cart', route => route.fulfill({ json: cart }));
    await page.route(url => url.pathname === '/api/cart/summary', route => route.fulfill({ json: {
      ...cart, ...(state === 'mixed' ? { subtotal: '9000', final_price: '9000' } : {}),
    } }));
    await page.route('**/api/delivery/calculate', route => {
      quotes.push(Number(route.request().postDataJSON().order_amount));
      return route.fulfill({ json: { available: true, delivery_price: '199', min_order_amount: '1000', message: 'Доставка доступна' } });
    });
    page.on('request', request => {
      const path = new URL(request.url()).pathname;
      if (path === '/api/delivery/time-slots') slots++;
      if (path === '/api/orders' && request.method() === 'POST') orders++;
    });
    await page.goto('/checkout');
    const main = page.locator('main');
    if (state === 'mixed') {
      const bill = main.locator('#checkout-step-6');
      await expect(bill.getByRole('button', { name: 'Создать заказ', exact: true })).toBeEnabled();
      await expect(bill).toContainText('Нет в наличии');
      expect(quotes.length).toBeGreaterThan(0);
      expect(quotes.every(value => value === 1500)).toBe(true);
      await expect(bill).toContainText(/1\s?699\s?₽/);
      await expect(bill).not.toContainText(/9\s?000\s?₽/);
    } else {
      await expect(main.getByText(state === 'empty' ? 'Корзина пуста' : 'Нет доступных товаров', { exact: true }).first()).toBeVisible();
      await expect(main.getByRole('link', { name: 'Перейти в каталог', exact: true })).toHaveAttribute('href', '/catalog');
      await page.waitForLoadState('networkidle');
      await expect(main).not.toContainText(/199\s?₽/);
      await expect(main.getByRole('button', { name: 'Создать заказ', exact: true })).toHaveCount(0);
      expect(quotes).toEqual([]);
      expect(slots).toBe(0);
    }
    await page.screenshot({ path: testInfo.outputPath('checkout-' + state + '.png'), fullPage: true });
    expect(orders).toBe(0);
    expect(consoleErrors.errors).toEqual([]);
  });
}
