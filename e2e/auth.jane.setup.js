// @ts-check
// T3 de V&V: sessão da cooperadora Jane, que modera os pedidos de licença do John.
import { test } from '@playwright/test';

const authFile = 'playwright/.auth/janeSmith.json';

test('authenticate jane', async ({ page }) => {
  await page.goto('/login');
  await page.fill("input[name='email']", 'jane@smith.com');
  await page.fill("input[name='password']", 'john');
  await page.getByRole('button', { name: 'Se connecter' }).click();
  await page.waitForURL('/app');
  await page.context().storageState({ path: authFile });
});
