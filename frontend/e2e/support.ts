import { execFileSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { APIRequestContext, Browser, Page, expect } from '@playwright/test';

export interface E2eUser {
  email: string;
  password: string;
}

const RISK_RULES = `
  ('UNLIMITED_LIABILITY', 'Responsabilité illimitée', 'Une partie engage sa responsabilité sans plafond ni exclusion des dommages indirects.', 'CRITICAL'),
  ('UNILATERAL_TERMINATION', 'Résiliation unilatérale', 'Une seule partie peut résilier à tout moment, sans motif ni préavis raisonnable.', 'HIGH'),
  ('LATE_PENALTIES', 'Pénalités élevées', 'Pénalités de retard ou forfaitaires disproportionnées ou non plafonnées.', 'HIGH')`;

/**
 * A new organization and its user, inserted in the local pgvector container: risk rules have no API, and a
 * direct insert skips the BCrypt cost of /api/auth/register.
 * A fresh tenant per test keeps tests independent and each one under the hourly quota.
 */
export function createOrganization(options: { riskRules: boolean }): E2eUser {
  const containers = execFileSync('docker', ['ps', '-q', '--filter', 'ancestor=pgvector/pgvector:pg17']).toString().split(/\s+/).filter(Boolean);
  if (containers.length !== 1) {
    throw new Error(`Expected one running pgvector/pgvector:pg17 container, found ${containers.length}`);
  }
  const id = randomUUID();
  const user = { email: `e2e-${id}@cloze.test`, password: randomUUID() };
  // {noop}: the DelegatingPasswordEncoder reads it; throwaway random password of a local test account
  const sql = `
    BEGIN;
    INSERT INTO organizations (id, name) VALUES ('${id}', 'E2E ${id}');
    INSERT INTO users (organization_id, email, password_hash) VALUES ('${id}', '${user.email}', '{noop}${user.password}');
    ${options.riskRules ? `INSERT INTO risk_rules (organization_id, code, title, description, severity) SELECT '${id}', r.* FROM (VALUES ${RISK_RULES}) AS r;` : ''}
    COMMIT;`;
  execFileSync('docker', ['exec', '-i', containers[0], 'psql', '-U', 'cloze', '-d', 'cloze', '-v', 'ON_ERROR_STOP=1', '-q'], { input: sql });
  return user;
}

export async function login(page: Page, user: E2eUser): Promise<void> {
  await page.goto('/login');
  await page.getByLabel('E-mail').fill(user.email);
  await page.getByLabel('Mot de passe').fill(user.password);
  await page.getByRole('button', { name: 'Se connecter' }).click();
  await expect(page.getByRole('heading', { name: 'Contrats' })).toBeVisible();
}

export async function apiToken(request: APIRequestContext, user: E2eUser): Promise<string> {
  const response = await request.post('/api/auth/login', { data: user });
  expect(response.status()).toBe(200);
  return ((await response.json()) as { token: string }).token;
}

/** Three pages, one topic each: a question about penalties must cite page 3. */
const CONTRACT_HTML = `
<style>body { font: 13pt serif; } section { break-after: page; }</style>
<section>
  <h1>Contrat de prestation de services informatiques</h1>
  <p>Entre la société Alpha Conseil SAS, ci-après le Prestataire, et la société Beta Distribution SARL, ci-après le Client.</p>
  <h2>Article 1 - Objet</h2>
  <p>Le Prestataire assure la maintenance du logiciel de gestion des stocks du Client.</p>
  <h2>Article 2 - Prix</h2>
  <p>Le Client verse au Prestataire une redevance annuelle de 48 000 euros hors taxes, payable par trimestre.</p>
</section>
<section>
  <h2>Article 3 - Durée</h2>
  <p>Le contrat est conclu pour douze mois. Il est reconduit tacitement par périodes successives de douze mois.</p>
  <h2>Article 4 - Résiliation</h2>
  <p>Le Prestataire peut résilier le contrat à tout moment, sans motif et sans préavis.</p>
  <h2>Article 5 - Propriété intellectuelle</h2>
  <p>Le Prestataire cède gratuitement au Client l'ensemble des droits sur les développements réalisés.</p>
</section>
<section>
  <h2>Article 6 - Responsabilité</h2>
  <p>Le Prestataire est responsable de manière illimitée de tous les dommages, directs et indirects, sans aucun plafond.</p>
  <h2>Article 7 - Pénalités de retard</h2>
  <p>En cas de retard de livraison, le Prestataire verse au Client une pénalité de 750 euros par jour calendaire de retard.</p>
  <h2>Article 8 - Juridiction</h2>
  <p>Tout litige relève du tribunal de commerce de Nanterre.</p>
</section>`;

export async function contractPdf(browser: Browser): Promise<Buffer> {
  const page = await browser.newPage();
  try {
    await page.setContent(CONTRACT_HTML);
    return await page.pdf({ format: 'A4' });
  } finally {
    await page.close();
  }
}
