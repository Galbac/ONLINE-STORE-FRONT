import { test, expect } from '../helpers/test-base';

test('catalog mounts only the filters for the current viewport and restores them on resize', async ({ customer, consoleErrors }) => {
  const { page } = customer;
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/catalog');
  const categories = page.getByRole('button', { name: 'Категории товаров', exact: true });
  const hiddenOrVisible = page.getByText('Категории товаров', { exact: true });
  const open = page.getByRole('button', { name: 'Фильтры', exact: true });
  const dialog = page.getByRole('dialog', { name: 'Фильтры каталога' });

  await expect(open).toBeVisible();
  await expect(hiddenOrVisible).toHaveCount(0);
  await open.click();
  await expect(dialog).toBeVisible();
  await expect(hiddenOrVisible).toHaveCount(1);
  await categories.click();
  await expect(dialog.getByRole('link', { name: /Все категории/ })).toBeVisible();

  await page.setViewportSize({ width: 1024, height: 900 });
  await expect(dialog).toHaveCount(0);
  await expect(hiddenOrVisible).toHaveCount(1);
  await expect(categories).toBeVisible();
  const all = page.getByRole('link', { name: /Все категории/ });
  await expect(all).toBeVisible();
  await categories.click();
  await expect(all).toHaveCount(0);
  await categories.click();
  await expect(all).toBeVisible();

  await page.setViewportSize({ width: 320, height: 700 });
  await expect(hiddenOrVisible).toHaveCount(0);
  await open.click();
  await expect(dialog).toBeVisible();
  await dialog.getByRole('button', { name: 'Закрыть фильтры' }).click();
  await expect(hiddenOrVisible).toHaveCount(0);
  expect(consoleErrors.errors).toEqual([]);
});
