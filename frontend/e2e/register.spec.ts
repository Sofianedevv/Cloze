import { randomUUID } from 'node:crypto';
import { expect, test } from '@playwright/test';

test('sign-up opens an empty workspace; the same email cannot sign up twice', async ({ page }) => {
  const user = { email: `e2e-signup-${randomUUID()}@cloze.test`, password: randomUUID() };

  // from the login page, as a visitor would
  const signUp = async (email: string) => {
    await page.getByRole('link', { name: 'Créer un compte' }).click();
    await expect(page.getByRole('heading', { name: 'Créer un compte' })).toBeVisible();
    await page.getByLabel('Organisation').fill('Cabinet E2E');
    await page.getByLabel('E-mail').fill(email);
    await page.getByLabel('Mot de passe').fill(user.password);
    await page.getByRole('button', { name: 'Créer le compte' }).click();
  };

  await page.goto('/login');
  await signUp(user.email);
  await expect(page.getByRole('heading', { name: 'Contrats' })).toBeVisible();
  await expect(page.getByText('Aucun contrat pour l’instant')).toBeVisible();

  await page.getByRole('button', { name: 'Se déconnecter' }).click();
  await signUp(user.email.toUpperCase());
  await expect(page.getByRole('alert')).toContainText('Un compte existe déjà pour cet e-mail.');
});
