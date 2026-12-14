import { expect, test } from '@playwright/test';
import { apiToken, contractPdf, createOrganization, login } from './support';

test('another organization sees neither the contract nor its analyses', async ({ page, request, browser }) => {
  const owner = createOrganization({ riskRules: false });
  const outsider = createOrganization({ riskRules: false });

  const ownerAuth = { Authorization: `Bearer ${await apiToken(request, owner)}` };
  const upload = await request.post('/api/contracts', {
    headers: ownerAuth,
    multipart: { file: { name: 'contrat-prive.pdf', mimeType: 'application/pdf', buffer: await contractPdf(browser) } },
  });
  expect(upload.status()).toBe(202);
  const { id } = (await upload.json()) as { id: string };

  await test.step('every contract endpoint answers 404 to the outsider', async () => {
    const headers = { Authorization: `Bearer ${await apiToken(request, outsider)}` };
    const calls = {
      contract: request.get(`/api/contracts/${id}`, { headers }),
      file: request.get(`/api/contracts/${id}/file`, { headers }),
      chunks: request.get(`/api/contracts/${id}/chunks`, { headers }),
      analysis: request.post(`/api/contracts/${id}/analysis`, { headers }),
      ask: request.post(`/api/contracts/${id}/ask/stream`, { headers, data: { question: 'Quel est le prix ?' } }),
      delete: request.delete(`/api/contracts/${id}`, { headers }),
    };
    for (const [name, call] of Object.entries(calls)) {
      expect((await call).status(), name).toBe(404);
    }
    const list = (await (await request.get('/api/contracts', { headers })).json()) as { id: string }[];
    expect(list.map((c) => c.id)).not.toContain(id);
    // the outsider's DELETE removed nothing
    expect((await request.get(`/api/contracts/${id}`, { headers: ownerAuth })).status()).toBe(200);
  });

  await test.step('the audit screen shows an error and no contract content', async () => {
    await login(page, outsider);
    await expect(page.getByText('Aucun contrat pour l’instant')).toBeVisible();

    await page.goto(`/contracts/${id}`);
    await expect(page.getByRole('alert')).toBeVisible();
    await expect(page.getByRole('tab')).toHaveCount(0);
    await expect(page.locator('.topbar .crumb.title')).toBeEmpty();
  });
});
