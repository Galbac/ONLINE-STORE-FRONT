import { expect, type Page } from '@playwright/test';

export async function openAdminSection(page: Page, title: string) {
  const section = page.locator('main:visible details.shift-section:visible').filter({
    has: page.locator('summary').and(page.getByText(title, { exact: true })),
  });
  await expect(section).toHaveCount(1);
  if (await section.locator(':scope > summary:visible').count() && await section.getAttribute('open') === null) {
    await section.locator(':scope > summary').click();
  }
  await expect(section).toHaveJSProperty('open', true);
  return section;
}

export async function openOrderPane(page: Page, name: 'Статус' | 'Клиент' | 'Состав' | 'Оплата') {
  const order = page.locator('.shift-order:visible');
  await expect(order.locator('fieldset').first()).toBeEnabled();
  if (page.viewportSize()!.width < 768) {
    const tab = order.getByRole('button', { name, exact: true });
    await tab.click();
    await expect(tab).toHaveAttribute('aria-pressed', 'true');
  }
}

export async function openOrderCancellation(page: Page) {
  const details = page.locator('.shift-order:visible details').filter({
    has: page.getByText('Указать причину отмены', { exact: true }),
  });
  await expect(details).toBeVisible();
  if (await details.getAttribute('open') === null) await details.locator('summary').click();
  await expect(details.getByRole('button', { name: 'Отменить заказ', exact: true })).toBeEnabled();
}

export async function confirmOrderCancellation(page: Page, notify?: boolean) {
  const dialog = page.getByRole('dialog', { name: /^Отменить заказ №/ });
  await expect(dialog).toContainText('Товары вернутся в продажу.');
  if (notify !== undefined) {
    await expect(dialog).toContainText(notify ? 'Покупателю отправим уведомление.' : 'Уведомление покупателю отключено.');
  }
  await dialog.getByRole('button', { name: 'Отменить заказ', exact: true }).click();
}
