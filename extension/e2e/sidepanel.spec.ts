import { expect, test } from './fixtures';

/** Pinned via manifest.key in wxt.config.ts; the helper's allowed_origins depends on it. */
const PINNED_EXTENSION_ID = 'aoebllkjmoebbillpmigofagijhhcjph';

test('loads with the pinned extension ID', ({ extensionId }) => {
  expect(extensionId).toBe(PINNED_EXTENSION_ID);
});

test('side panel renders the empty crate and finds the helper', async ({
  context,
  extensionId,
}) => {
  const page = await context.newPage();
  await page.goto(`chrome-extension://${extensionId}/sidepanel.html`);
  await expect(page.getByRole('heading', { name: 'CrateDigger' })).toBeVisible();
  await expect(page.getByText(/your crate is empty/i)).toBeVisible();
  await expect(page.getByRole('button', { name: 'Helper connected' })).toBeVisible();
});
