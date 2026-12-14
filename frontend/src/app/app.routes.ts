import { Routes } from '@angular/router';
import { authGuard } from './auth/auth.guard';
import { LoginPage } from './auth/login.page';
import { ContractsPage } from './contracts/contracts.page';

export const routes: Routes = [
  { path: 'login', component: LoginPage, title: 'Connexion · Cloze' },
  { path: '', component: ContractsPage, canActivate: [authGuard], title: 'Contrats · Cloze' },
  {
    path: 'contracts/:id',
    // the PDF viewer stays out of the initial bundle
    loadComponent: () => import('./audit/audit.page').then((m) => m.AuditPage),
    canActivate: [authGuard],
    title: 'Audit · Cloze',
  },
  { path: '**', redirectTo: '' },
];
