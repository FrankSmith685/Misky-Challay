import { expect, test } from '@playwright/test';
import { setupStorefront } from './fixtures/storefront';

for (const { device, viewport, navigation } of [
  {
    device: 'escritorio',
    viewport: { width: 1440, height: 900 },
    navigation: 'Navegación de mi cuenta',
  },
  {
    device: 'móvil',
    viewport: { width: 390, height: 844 },
    navigation: null,
  },
] as const) {
  test(`el enlace antiguo abre Mis diseños y desaparece de los menús en ${device}`, async ({ page }) => {
    await setupStorefront(page, { admin: true });
    await page.setViewportSize(viewport);
    await page.goto('/cuenta/bowls-guardados');

    await expect(page).toHaveURL(/\/cuenta\/disenos$/);
    await expect(page.getByRole('heading', { level: 1, name: 'Mis diseños' })).toBeVisible();
    if (navigation) {
      const accountNav = page.getByRole('navigation', { name: navigation });
      await expect(accountNav.getByRole('link', { name: 'Mis diseños' })).toHaveAttribute('aria-current', 'page');
    }
    await expect(page.locator('a[href="/cuenta/bowls-guardados"]')).toHaveCount(0);

    await page.getByRole('button', { name: /^Mi cuenta · / }).click();
    const accountMenu = page.locator('[role="menu"], [role="dialog"]').filter({
      has: page.locator('a[href="/cuenta/disenos"]'),
    });
    await expect(accountMenu.getByText('Mis diseños', { exact: true })).toBeVisible();
    await expect(accountMenu.getByText(/bowls guardados/i)).toHaveCount(0);
  });
}
