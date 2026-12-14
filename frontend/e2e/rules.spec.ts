import { expect, test } from '@playwright/test';
import { createOrganization, login } from './support';

test('risk rules: the defaults are listed, then created, edited, switched off and deleted for good', async ({ page }) => {
  const user = createOrganization({ riskRules: true });
  await login(page, user);
  await page.getByRole('link', { name: 'Règles de risque' }).click();
  await expect(page.getByRole('heading', { name: 'Règles de risque' })).toBeVisible();
  const card = (code: string) => page.locator('article.rule').filter({ hasText: code });
  await expect(card('UNLIMITED_LIABILITY').locator('.sev')).toHaveText('Critique');

  await test.step('create', async () => {
    await page.getByRole('button', { name: 'Nouvelle règle' }).click();
    await page.getByLabel('Code').fill('clause exclusivité');
    await expect(page.getByLabel('Code')).toHaveValue('CLAUSE_EXCLUSIVITE');
    await page.getByLabel('Titre').fill('Exclusivité');
    await page.getByLabel('Ce que l’analyse doit repérer').fill('Le client ne peut traiter avec aucun autre fournisseur.');
    await page.getByLabel('Sévérité').selectOption({ label: 'Élevée' });
    await page.getByRole('button', { name: 'Créer la règle' }).click();
    await expect(card('CLAUSE_EXCLUSIVITE').locator('.sev')).toHaveText('Élevée');
  });

  await test.step('edit, switch off and delete', async () => {
    await card('JURISDICTION').getByRole('button', { name: 'Modifier' }).click();
    await page.getByLabel('Titre').fill('Tribunal éloigné');
    await page.getByLabel('Sévérité').selectOption({ label: 'Moyenne' });
    await page.getByRole('button', { name: 'Enregistrer' }).click();
    await expect(card('JURISDICTION').locator('h3')).toHaveText('Tribunal éloigné');

    await page.getByRole('switch', { name: 'Règle TACIT_RENEWAL active' }).click();
    await expect(page.getByRole('switch', { name: 'Règle TACIT_RENEWAL active' })).toHaveAttribute('aria-checked', 'false');

    await page.getByRole('button', { name: 'Supprimer IP_ASSIGNMENT' }).click();
    if (process.env['E2E_SCREENSHOTS']) {
      await page.screenshot({ path: `${process.env['E2E_SCREENSHOTS']}/rules.png`, fullPage: true });
    }
    await page.getByRole('group', { name: 'Supprimer IP_ASSIGNMENT ?' }).getByRole('button', { name: 'Supprimer' }).click();
    await expect(card('IP_ASSIGNMENT')).toHaveCount(0);
  });

  await test.step('everything is stored', async () => {
    await page.reload();
    await expect(card('CLAUSE_EXCLUSIVITE')).toBeVisible();
    await expect(card('JURISDICTION').locator('h3')).toHaveText('Tribunal éloigné');
    await expect(card('JURISDICTION').locator('.sev')).toHaveText('Moyenne');
    await expect(card('TACIT_RENEWAL')).toContainText('Désactivée');
    await expect(card('IP_ASSIGNMENT')).toHaveCount(0);
    await expect(page.getByText('6 / 50')).toBeVisible();
  });
});
