import { ChangeDetectionStrategy, Component, DestroyRef, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { Router, RouterLink } from '@angular/router';
import { ContractResponse, errorMessage } from '../api';
import { AuthService } from '../auth/auth.service';
import { STATUS_LABEL, formatDate } from '../format';
import { ContractApi } from './contract-api.service';

interface ContractRow {
  id: string;
  title: string;
  fileName: string;
  status: ContractResponse['status'];
  statusLabel: string;
  date: string;
}

@Component({
  selector: 'app-contracts',
  imports: [RouterLink],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <header class="topbar">
      <span class="wordmark">Cloze</span>
      <span class="spacer"></span>
      <span class="muted">{{ auth.email() }}</span>
      <button class="btn ghost" type="button" (click)="logout()">Se déconnecter</button>
    </header>

    <main class="page">
      <div class="page-head">
        <h1>Contrats</h1>
        <label class="btn primary" [class.disabled]="uploading()">
          <input type="file" accept=".pdf,.docx" hidden [disabled]="uploading()" (change)="upload($event)" />
          {{ uploading() ? 'Envoi…' : 'Importer un contrat' }}
        </label>
      </div>
      <p class="muted">PDF ou DOCX, 20 Mo au plus. L'indexation démarre dès l'envoi</p>

      @if (error(); as message) {
        <p class="error" role="alert">{{ message }}</p>
      }

      @if (loaded() && rows().length === 0) {
        <div class="empty">
          <p>Aucun contrat pour l'instant</p>
          <p class="muted">Importez un PDF pour obtenir sa fiche, ses clauses à risque et poser vos questions</p>
        </div>
      } @else {
        <ul class="contract-list">
          @for (row of rows(); track row.id) {
            <li>
              <a class="contract-row" [routerLink]="['/contracts', row.id]">
                <span class="title">{{ row.title }}</span>
                <span class="mono muted">{{ row.fileName }}</span>
                <span class="status" [attr.data-status]="row.status">{{ row.statusLabel }}</span>
                <span class="mono muted">{{ row.date }}</span>
              </a>
            </li>
          }
        </ul>
      }
    </main>
  `,
})
export class ContractsPage {
  protected readonly auth = inject(AuthService);
  private readonly api = inject(ContractApi);
  private readonly router = inject(Router);
  private readonly destroyRef = inject(DestroyRef);

  readonly rows = signal<ContractRow[]>([]);
  readonly loaded = signal(false);
  readonly uploading = signal(false);
  readonly error = signal<string | null>(null);

  constructor() {
    this.api
      .list()
      .pipe(takeUntilDestroyed())
      .subscribe({
        next: (contracts) => {
          this.rows.set(contracts.map(toRow));
          this.loaded.set(true);
        },
        error: (e: unknown) => this.error.set(errorMessage(e)),
      });
  }

  /** The audit screen follows the indexing status of the new contract. */
  upload(event: Event): void {
    const inputEl = event.target as HTMLInputElement;
    const file = inputEl.files?.[0];
    inputEl.value = '';
    if (!file) return;
    this.uploading.set(true);
    this.error.set(null);
    this.api
      .upload(file)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (contract) => this.router.navigate(['/contracts', contract.id]),
        error: (e: unknown) => {
          this.uploading.set(false);
          this.error.set(errorMessage(e));
        },
      });
  }

  logout(): void {
    this.auth.logout();
    this.router.navigate(['/login']);
  }
}

function toRow(c: ContractResponse): ContractRow {
  return {
    id: c.id,
    title: c.title,
    fileName: c.fileName,
    status: c.status,
    statusLabel: STATUS_LABEL[c.status],
    date: formatDate(c.createdAt),
  };
}
