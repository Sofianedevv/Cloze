import { expect, test } from '@playwright/test';
import { apiToken, contractPdf, createOrganization, login } from './support';

// real OpenAI calls: indexing, a full analysis and two answers
test.setTimeout(5 * 60_000);

test('login, upload, analysis, sourced answer and refusal', async ({ page, browser }) => {
  const user = createOrganization({ riskRules: true });

  await test.step('login opens the contract dashboard', async () => {
    await login(page, user);
    await expect(page.getByText(user.email)).toBeVisible();
    await expect(page.getByText('Aucun contrat pour l’instant')).toBeVisible();
  });

  await test.step('upload opens the audit and indexing reaches READY', async () => {
    await page.locator('input[type=file]').setInputFiles({ name: 'contrat-e2e.pdf', mimeType: 'application/pdf', buffer: await contractPdf(browser) });
    await expect(page).toHaveURL(/\/contracts\/[0-9a-f-]{36}$/);
    await expect(page.locator('.topbar .status')).toHaveText('Prêt', { timeout: 90_000 });
    await expect(page.getByText('Indexation en cours')).toBeHidden();
  });

  await test.step('analysis shows the summary and the risky clauses', async () => {
    await page.getByRole('button', { name: 'Lancer l’analyse' }).click();
    await expect(page.getByRole('button', { name: 'Relancer l’analyse' })).toBeVisible({ timeout: 120_000 });

    const parties = page.locator('.fact').filter({ has: page.getByRole('heading', { name: 'Parties' }) });
    await expect(parties.locator('.statement').first()).toContainText(/Alpha Conseil|Beta Distribution/);
    await expect(parties.locator('.badge.verified').first()).toBeVisible();

    await page.getByRole('tab', { name: 'Clauses à risque' }).click();
    const unlimited = page.locator('article.risk').filter({ hasText: 'UNLIMITED_LIABILITY' });
    await expect(unlimited.locator('.sev')).toHaveText('Critique');
    await expect(unlimited.locator('.cite-page')).toHaveText('p. 3');
  });

  await test.step('reopening the contract shows the saved analysis without a new run', async () => {
    const runs: string[] = [];
    page.on('request', (r) => r.method() === 'POST' && r.url().endsWith('/analysis') && runs.push(r.url()));
    await page.reload();

    await expect(page.getByRole('button', { name: 'Relancer l’analyse' })).toBeEnabled();
    await expect(page.getByText(/Analyse du/)).toBeVisible();
    await page.getByRole('tab', { name: 'Clauses à risque' }).click();
    await expect(page.locator('article.risk').filter({ hasText: 'UNLIMITED_LIABILITY' }).locator('.sev')).toHaveText('Critique');
    expect(runs).toEqual([]);
  });

  await test.step('a question answered by the document streams with sources that open the right page', async () => {
    await page.getByRole('tab', { name: 'Assistant Q&A' }).click();
    const stream = page.waitForResponse((r) => r.url().endsWith('/ask/stream'));
    await page.getByLabel('Question sur le contrat').fill('Quel est le montant de la pénalité par jour de retard de livraison ?');
    await page.getByRole('button', { name: 'Demander' }).click();

    const response = await stream;
    expect(response.headers()['content-type']).toContain('text/event-stream');
    // several token events: the answer arrived in pieces, not in one block at the end
    expect((await response.text()).match(/^event:\s*token$/gm)?.length ?? 0).toBeGreaterThan(1);

    await expect(page.locator('.answer')).toContainText('750');
    await expect(page.locator('.answer .ref').first()).toBeVisible();
    await expect(page.locator('.caret')).toHaveCount(0);

    await page.getByRole('list', { name: 'Sources' }).getByRole('button').filter({ hasText: 'p. 3' }).first().click();
    await expect(page.locator('.viewer-note')).toHaveText(/^Page 3 · extrait surligné\s*$/);
    await expect(page.locator('#pageNumber')).toHaveValue('3');
  });

  await test.step('a question the document cannot answer is refused explicitly', async () => {
    await page.getByLabel('Question sur le contrat').fill('Quel est le numéro de TVA intracommunautaire de la société Beta Distribution ?');
    await page.getByRole('button', { name: 'Demander' }).click();

    await expect(page.locator('.refusal')).toContainText('Information absente du document', { timeout: 60_000 });
    await expect(page.locator('.answer')).toHaveCount(0);
    await expect(page.getByRole('list', { name: 'Sources' })).toHaveCount(0);
  });

  await test.step('the contract is deleted from the list after confirmation', async () => {
    const id = page.url().split('/').pop()!;
    await page.getByRole('link', { name: 'Retour aux contrats' }).click();
    await page.getByRole('button', { name: 'Supprimer contrat-e2e' }).click();
    if (process.env['E2E_SCREENSHOTS']) {
      await page.screenshot({ path: `${process.env['E2E_SCREENSHOTS']}/delete-confirm.png` });
    }
    await page.getByRole('group', { name: 'Supprimer contrat-e2e ?' }).getByRole('button', { name: 'Supprimer' }).click();

    await expect(page.getByText('Aucun contrat pour l’instant')).toBeVisible();
    const token = await apiToken(page.request, user);
    const response = await page.request.get(`/api/contracts/${id}`, { headers: { Authorization: `Bearer ${token}` } });
    expect(response.status()).toBe(404);
  });
});
