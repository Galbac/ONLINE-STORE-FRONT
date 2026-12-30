import { test, expect } from '../helpers/test-base';

test.use({ serviceWorkers: 'block' });

test('picker can print and assemble; courier sees delivery instructions and completes the order', async ({ page, context, consoleErrors }, testInfo) => {
  test.setTimeout(60000);
  await context.addInitScript(() => {
    if (window.top !== window) return;
    localStorage.setItem('pobeda_cookie_consent', 'accepted');
    localStorage.setItem('pwa_dismissed', String(Date.now()));
  });
  const auth = async (phone: string) => {
    const response = await page.request.post('/api/auth/login', { data: { login: phone, password: 'StrongPassword123' } });
    expect(response.status()).toBe(200);
    return { Authorization: `Bearer ${(await response.json()).access_token}` };
  };
  const admin = await auth('+79990000001');
  const customer = await auth('+79990000003');
  const login = async (phone: string, path: string) => {
    await page.goto(`/admin/login?next=${encodeURIComponent(path)}`);
    await page.locator('[name=login]:visible').fill(phone);
    await page.locator('[name=password]:visible').fill('StrongPassword123');
    await page.locator('[type=submit]:visible').click();
    await page.waitForURL(url => url.pathname === path);
  };
  const categories = await (await page.request.get('/api/categories')).json();
  const store = (await (await page.request.get('/api/delivery/pickup-points')).json()).items[0];
  const query = `?store_id=${store.id}`;
  const suffix = Date.now().toString();
  const staff: { id: number; phone: string }[] = [];
  let productId: number | undefined;
  let addressId: number | undefined;
  let orderId: number | undefined;
  let delivered = false;
  try {
    for (const [index, role] of ['picker', 'courier'].entries()) {
      const response = await page.request.post('/api/admin/staff', { headers: admin, data: {
        name: `Fulfillment ${role} ${suffix}`, phone: `+7994${suffix.slice(-6)}${index}`, password: 'StrongPassword123', role,
      } });
      expect(response.status()).toBe(201);
      staff.push(await response.json());
    }
    const created = await page.request.post('/api/admin/products', { headers: admin, data: {
      name: `Fulfillment product ${suffix}`, slug: `fulfillment-${suffix}`, sku: `TEST-${suffix}`, category_id: categories.items[0].id,
      price: '5000', unit: 'шт', product_type: 'piece', quantity_step: 1, min_quantity: 1, stock_quantity: 10, low_stock_threshold: 0,
    } });
    expect(created.status()).toBe(201);
    const product = await created.json();
    expect(product.sku).toBe('TEST-' + suffix);
    productId = product.id;
    expect((await page.request.patch(`/api/admin/products/${productId}/stores/${store.id}`, { headers: admin, data: { stock_quantity: 10, price: '5000' } })).status()).toBe(200);
    const address = await page.request.post('/api/profile/addresses', { headers: customer, data: {
      title: `Fulfillment ${suffix}`, city: store.city, street: 'Контрольная улица', house: '123', building: '2',
      apartment: '15', entrance: '3', floor: '4', intercom: '159', comment: 'Вход со двора',
    } });
    expect(address.status()).toBe(201);
    addressId = (await address.json()).id;
    await page.request.delete('/api/cart' + query, { headers: customer });
    expect((await page.request.post('/api/cart/items' + query, { headers: customer, data: { product_id: productId, quantity: 1 } })).status()).toBe(201);
    const tomorrow = new Date(); tomorrow.setDate(tomorrow.getDate() + 1);
    const createdOrder = await page.request.post('/api/orders' + query, { headers: customer, data: {
      delivery_type: 'delivery', payment_method: 'on_delivery', address_id: addressId,
      customer_name: 'Контроль доставки', customer_phone: '+79990000003', delivery_date: tomorrow.toISOString().slice(0, 10),
      comment: 'Позвонить перед приездом', leave_at_door: true, dont_ring_doorbell: true,
    } });
    expect(createdOrder.status()).toBe(201);
    const order = await createdOrder.json(); orderId = order.id;
    expect((await page.request.post(`/api/admin/orders/${orderId}/confirm`, { headers: admin, data: {} })).status()).toBe(200);
    const findOrder = async (endpoint: string) => {
      const row = page.getByRole('article').filter({
        has: page.getByText('№' + order.order_number, { exact: true }),
      });
      const next = page.getByRole('button', { name: 'Следующая страница', exact: true });
      await expect(page.getByRole('article').first()).toBeVisible();
      while (!await row.isVisible() && await next.isVisible() && await next.isEnabled()) {
        const loaded = page.waitForResponse(r => new URL(r.url()).pathname === endpoint);
        await next.click();
        expect((await loaded).status()).toBe(200);
        await expect(page.getByRole('navigation', { name: 'Страницы', exact: true })).toHaveAttribute('aria-busy', 'false');
      }
      await expect(row).toBeVisible();
      return row;
    };
    await login(staff[0]!.phone, '/admin/orders/assembly');
    const assembling = await findOrder('/api/admin/orders/assembly');
    const search = page.getByRole('searchbox', { name: 'Поиск в очереди' });
    await search.fill('Нет такого ' + suffix);
    await expect(page.locator('.shift-count')).toHaveText('0');
    await expect(assembling).toHaveCount(0);
    const number = order.order_number.toLowerCase();
    await search.fill(number);
    await expect(page.locator('.shift-count')).toHaveText('1');
    expect(new URL(page.url()).searchParams.get('q')).toBe(number);
    expect(new URL(page.url()).searchParams.get('page') ?? '1').toBe('1');
    await expect(page.getByRole('article')).toHaveCount(1);
    const checklist = assembling.locator('summary');
    await checklist.click();
    await expect(assembling).toContainText('TEST-' + suffix);
    const box = assembling.getByRole('checkbox', { name: new RegExp(product.name) });
    await expect(box).not.toBeChecked();
    await box.check();
    await expect(checklist).toContainText('1 из 1');
    const popup = context.waitForEvent('page');
    await assembling.getByRole('link', { name: 'Печать листа', exact: true }).click();
    const print = await popup;
    await expect(print.frameLocator('iframe:visible').locator('body')).toContainText(order.order_number);
    await expect(print.frameLocator('iframe:visible').locator('body')).toContainText(product.name);
    await expect(print.frameLocator('iframe:visible').locator('body')).toContainText('TEST-' + suffix);
    expect((await print.locator('iframe:visible').getAttribute('sandbox'))?.split(' ')).not.toContain('allow-scripts');
    await expect(print.getByRole('button', { name: 'Печать', exact: true })).toBeEnabled();
    await print.evaluate(() => {
      const frame = Array.from(document.querySelectorAll('iframe')).find(node => node.getClientRects().length)!;
      const calls = { document: 0, frame: 0 };
      (window as unknown as { __printCalls: typeof calls }).__printCalls = calls;
      window.print = () => { calls.document++; };
      frame.contentWindow!.print = () => { calls.frame++; };
    });
    await print.getByRole('button', { name: 'Печать', exact: true }).click();
    await print.keyboard.press('Control+p');
    await print.keyboard.press('Meta+p');
    expect(await print.evaluate(() => (window as unknown as { __printCalls: { document: number; frame: number } }).__printCalls)).toEqual({ document: 0, frame: 3 });
    await print.screenshot({ path: testInfo.outputPath('picker-print.png'), fullPage: true });
    await print.close();
    await assembling.getByRole('button', { name: 'Начать сборку', exact: true }).click();
    await expect(assembling.getByRole('button', { name: 'Собрано', exact: true })).toBeVisible();
    await page.reload();
    await expect(search).toHaveValue(number);
    await expect(page.getByRole('article')).toHaveCount(1);
    await findOrder('/api/admin/orders/assembly');
    await checklist.click();
    await expect(box).toBeChecked();
    await expect(checklist).toContainText('1 из 1');
    await box.uncheck();
    await search.fill('Нет такого ' + suffix);
    await expect(assembling).toHaveCount(0);
    await search.fill(number);
    await expect(assembling).toBeVisible();
    await checklist.click();
    await expect(box).not.toBeChecked();
    await box.check();
    await assembling.getByRole('button', { name: 'Собрано', exact: true }).click();
    await expect(assembling).toHaveCount(0);
    await login(staff[1]!.phone, '/admin/orders/courier');
    const delivery = await findOrder('/api/admin/orders/courier/queue');
    const pagination = page.getByRole('navigation', { name: 'Страницы', exact: true });
    const selected = pagination.locator('[aria-current=page]');
    const current = await selected.count() ? await selected.innerText() : '1';
    const limit = await pagination.getByRole('combobox').inputValue();
    const queue = await page.request.get('/api/admin/orders/courier/queue?page=' + current + '&limit=' + limit, {
      headers: await auth(staff[1]!.phone),
    });
    expect(queue.status()).toBe(200);
    const queued = (await queue.json()).items.find((item: { id: number }) => item.id === orderId);
    await search.fill(number);
    await expect(page.locator('.shift-count')).toHaveText('1');
    await expect(page.getByRole('article')).toHaveCount(1);
    await expect(delivery).toBeVisible();
    expect(queued.address.street).toBe('Контрольная улица');
    expect(queued.address.intercom).toBe('159');
    await expect(delivery).toContainText('Контрольная улица');
    await expect(delivery).toContainText('домофон 159');
    await expect(delivery).toContainText('Вход со двора');
    await expect(delivery).toContainText('Позвонить перед приездом');
    await expect(delivery).toContainText('Не звонить в дверь');
    await expect(delivery).toContainText('Оставить у двери');
    await expect(delivery).toContainText('Сумма заказа:');
    await expect(delivery).toContainText('Оплата:');
    if (page.viewportSize()!.width < 640) {
      const card = await delivery.boundingBox();
      const address = await delivery.getByText(/^Адрес:/).boundingBox();
      expect(address!.width).toBeGreaterThan(card!.width - 48);
    }
    await delivery.screenshot({ path: testInfo.outputPath('courier-readable-address.png') });
    await delivery.getByRole('button', { name: 'Забрать заказ', exact: true }).click();
    await expect(delivery.getByRole('button', { name: 'Вручено покупателю', exact: true })).toBeVisible();
    await page.reload();
    await findOrder('/api/admin/orders/courier/queue');
    await page.screenshot({ path: testInfo.outputPath('courier-delivery.png'), fullPage: true });
    await expect(search).toHaveValue(number);
    const handover = delivery.getByRole('button', { name: 'Вручено покупателю', exact: true });
    await handover.click();
    const dialog = page.getByRole('alertdialog', { name: 'Подтвердить вручение' });
    const due = new Intl.NumberFormat('ru-RU', { style: 'currency', currency: 'RUB', minimumFractionDigits: 0 })
      .format(Number(queued.final_price));
    await expect(dialog).toContainText(due);
    await expect(dialog.getByRole('button', { name: 'Назад' })).toBeFocused();
    await page.screenshot({ path: testInfo.outputPath('courier-payment.png') });
    await dialog.getByRole('button', { name: 'Назад' }).click();
    await expect(dialog).not.toBeVisible();
    const pending = await (await page.request.get('/api/admin/orders/' + orderId, { headers: admin })).json();
    expect(pending.status).toBe('delivering');
    expect(pending.payment_status).not.toBe('paid');
    await handover.click();
    await dialog.getByRole('button', { name: 'Оплата получена' }).click();
    await expect(delivery).toHaveCount(0);
    const persisted = await (await page.request.get(`/api/admin/orders/${orderId}`, { headers: admin })).json();
    expect(persisted.status).toBe('delivered');
    expect(persisted.payment_status).toBe('paid');
    delivered = true;
    const stocks = await (await page.request.get(`/api/admin/products/${productId}/stores`, { headers: admin })).json();
    const stock = stocks.find((item: { store_id: number }) => item.store_id === store.id);
    expect(Number(stock.stock_quantity)).toBe(9);
    expect(Number(stock.reserved_quantity)).toBe(0);
    const reviewText = `Проверенный отзыв после доставки ${suffix}`;
    await page.goto('/login?mode=form&next=' + encodeURIComponent('/product/' + product.slug));
    await page.getByRole('textbox', { name: 'Номер телефона' }).fill('+79990000003');
    await page.getByLabel('Пароль', { exact: true }).fill('StrongPassword123');
    await page.getByRole('button', { name: 'Войти', exact: true }).click();
    await page.waitForURL('**/product/' + product.slug);
    await page.getByRole('button', { name: 'Написать первый отзыв', exact: true }).click();
    await page.getByPlaceholder('Расскажите о вкусе, качестве и свежести...').fill(reviewText);
    await page.getByPlaceholder('Что понравилось?').fill('Доставили свежим');
    const posted = page.waitForResponse(response => response.request().method() === 'POST' && new URL(response.url()).pathname === `/api/products/${productId}/reviews`);
    await page.getByRole('button', { name: 'Опубликовать отзыв', exact: true }).click();
    const postedResponse = await posted;
    expect(postedResponse.status()).toBe(201);
    const review = await postedResponse.json();
    await expect(page.getByText(reviewText, { exact: true })).toBeVisible();
    await login('+79990000001', '/admin/reviews');
    const reviewCard = page.getByRole('main').getByText(reviewText, { exact: true }).locator('..');
    await expect(reviewCard).toContainText(product.name);
    await expect(reviewCard).toContainText('Арт. ' + product.sku);
    const reviewSearch = page.getByRole('searchbox', { name: 'Поиск отзывов' });
    await reviewSearch.fill(product.sku);
    await expect(page.getByText('Всего · 1', { exact: true })).toBeVisible();
    const hidden = page.waitForResponse(response => response.request().method() === 'PATCH' && new URL(response.url()).pathname === `/api/admin/reviews/${review.id}/moderate`);
    await reviewCard.getByRole('button', { name: 'Скрыть', exact: true }).click();
    expect((await hidden).status()).toBe(200);
    await expect(reviewCard.getByText('Скрыт', { exact: true })).toBeVisible();
    await expect(reviewSearch).toHaveValue(product.sku);
    await page.getByRole('button', { name: 'Скрытые', exact: true }).click();
    await expect(reviewCard).toBeVisible();
    const publicReviews = () => page.request.get(`/api/products/${productId}/reviews`).then(response => response.json());
    expect((await publicReviews()).items.some((item: { id: number }) => item.id === review.id)).toBe(false);
    await page.reload();
    await expect(reviewCard.getByText('Скрыт', { exact: true })).toBeVisible();
    await reviewCard.getByRole('button', { name: 'Одобрить', exact: true }).click();
    await expect(reviewCard).toHaveCount(0);
    await page.getByRole('button', { name: 'Одобренные', exact: true }).click();
    await expect(reviewCard).toContainText('Опубликован');
    const approved = await publicReviews();
    expect(approved.items.some((item: { id: number }) => item.id === review.id)).toBe(true);
    expect(approved.average_rating).toBe(5);
    await page.goto('/product/' + product.slug);
    await expect(page.getByText(reviewText, { exact: true })).toBeVisible();
    expect(consoleErrors.errors).toEqual([]);
  } finally {
    if (orderId !== undefined && !delivered) await page.request.post(`/api/admin/orders/${orderId}/cancel`, { headers: admin, data: { reason: 'Isolated fulfillment cleanup' } });
    await page.request.delete('/api/cart' + query, { headers: customer });
    if (productId !== undefined) await page.request.delete(`/api/admin/products/${productId}`, { headers: admin });
    if (addressId !== undefined) await page.request.delete(`/api/profile/addresses/${addressId}`, { headers: customer });
    for (const member of staff) await page.request.delete(`/api/admin/staff/${member.id}`, { headers: admin });
  }
});
