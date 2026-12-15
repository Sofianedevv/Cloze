import { Routes } from '@angular/router';
import { authGuard, guestGuard, signedInMatch } from './auth/auth.guard';
import { LoginPage } from './auth/login.page';
import { RegisterPage } from './auth/register.page';
import { ContractsPage } from './contracts/contracts.page';
import { LandingPage } from './landing/landing.page';
import { LEGAL_PAGES } from './legal/legal-links';
import { LegalPage } from './legal/legal.page';
import { RulesPage } from './rules/rules.page';
import { SettingsPage } from './settings/settings.page';

export const routes: Routes = [
  { path: 'login', component: LoginPage, canActivate: [guestGuard], title: 'Connexion · Cloze' },
  { path: 'register', component: RegisterPage, canActivate: [guestGuard], title: 'Créer un compte · Cloze' },
  // same path twice: canMatch picks the workspace when signed in, the landing otherwise
  { path: '', component: ContractsPage, canMatch: [signedInMatch], title: 'Contrats · Cloze' },
  { path: '', component: LandingPage, title: 'Cloze · Audit de contrats sourcé' },
  {
    path: 'contracts/:id',
    // the PDF viewer stays out of the initial bundle
    loadComponent: () => import('./audit/audit.page').then((m) => m.AuditPage),
    canActivate: [authGuard],
    title: 'Audit · Cloze',
  },
  { path: 'rules', component: RulesPage, canActivate: [authGuard], title: 'Règles de risque · Cloze' },
  { path: 'settings', component: SettingsPage, canActivate: [authGuard], title: 'Paramètres · Cloze' },
  // public, signed in or not
  ...LEGAL_PAGES.map((p) => ({ path: `legal/${p.doc}`, component: LegalPage, data: { doc: p.doc }, title: `${p.label} · Cloze` })),
  { path: '**', redirectTo: '' },
];
