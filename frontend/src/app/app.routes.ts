import { Routes } from '@angular/router';
import { authGuard, guestGuard, signedInMatch } from './auth/auth.guard';
import { LoginPage } from './auth/login.page';
import { RegisterPage } from './auth/register.page';
import { ContractsPage } from './contracts/contracts.page';
import { LandingPage } from './landing/landing.page';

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
  { path: '**', redirectTo: '' },
];
