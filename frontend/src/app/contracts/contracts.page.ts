import { ChangeDetectionStrategy, Component, DestroyRef, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { Router, RouterLink } from '@angular/router';
import { ApiError, ContractResponse, errorMessage } from '../api';
import { AuthService } from '../auth/auth.service';
import { STATUS_LABEL, formatDate, formatDay } from '../format';
import { Icon } from '../icon';
import { LegalLinks, NOT_LEGAL_ADVICE } from '../legal/legal-links';
import { ContractApi } from './contract-api.service';

interface ContractRow {
  id: string;
  title: string;
  fileName: string;
  status: ContractResponse['status'];
  statusLabel: string;
  failureReason: string | null;
  date: string;
  expires: string;
}

@Component({
  selector: 'app-contracts',
  imports: [RouterLink, Icon, LegalLinks],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <header class="topbar">
      <span class="wordmark">Cloze</span>
      <span class="spacer"></span>
      <a class="btn ghost" routerLink="/rules">Règles de risque</a>
      <a class="btn ghost" routerLink="/settings">Paramètres</a>
      <span class="account muted">{{ auth.email() }}</span>
      <button class="btn ghost" type="button" aria-label="Se déconnecter" (click)="logout()">
        <app-icon name="logout" /><span class="btn-label">Se déconnecter</span>
      </button>
    </header>

    <main class="page">
      <div class="page-head">
        <h1>Contrats</h1>
        @if (loaded() && rows().length) {
          <span class="mono muted">{{ rows().length }} {{ rows().length > 1 ? 'documents' : 'document' }}</span>
        }
      </div>

      <label class="dropzone" [class.over]="dragging()" [class.busy]="!!uploading()"
             (dragover)="onDragOver($event)" (dragleave)="dragging.set(false)" (drop)="onDrop($event)">
        <input class="sr-only" type="file" accept=".pdf,.docx" [disabled]="!!uploading()" (change)="pick($event)" />
        <app-icon name="upload" />
        @if (uploading(); as name) {
          <span class="dropzone-title">Envoi de {{ name }}</span>
          <span class="progress" aria-hidden="true"></span>
          <span class="muted" role="status">L’audit s’ouvre dès réception, l’indexation y est suivie en direct</span>
        } @else {
          <span class="dropzone-title">Déposez un contrat ou <u>choisissez un fichier</u></span>
          <span class="muted">PDF ou DOCX, 20 Mo au plus. L’indexation démarre dès l’envoi</span>
        }
      </label>

      @if (error(); as message) {
        <p class="callout error" role="alert"><app-icon name="alert" />{{ message }}</p>
      }

      @if (!loaded() && !error()) {
        <div class="table" aria-hidden="true">
          @for (i of [1, 2, 3, 4]; track i) {
            <div class="contract-row skeleton-row"><span class="skeleton"></span><span class="skeleton"></span><span class="skeleton short"></span><span class="skeleton short"></span></div>
          }
        </div>
      } @else if (loaded() && rows().length === 0) {
        <div class="empty-state">
          <app-icon name="file" />
          <p class="empty-title">Aucun contrat pour l’instant</p>
          <p class="muted">Importez un PDF pour obtenir sa fiche, ses clauses à risque et poser vos questions</p>
        </div>
      } @else if (rows().length) {
        <div class="table">
          <div class="contract-item head-row" aria-hidden="true">
            <div class="contract-row head"><span>Contrat</span><span>Fichier</span><span>Statut</span><span>Importé le</span><span>Supprimé le</span></div>
            <span class="row-actions"></span>
          </div>
          <ul class="contract-list">
            @for (row of rows(); track row.id) {
              <li class="contract-item">
                <a class="contract-row" [routerLink]="['/contracts', row.id]">
                  <span class="title">{{ row.title }}</span>
                  <span class="mono muted">{{ row.fileName }}</span>
                  <span class="status" [attr.data-status]="row.status" [attr.title]="row.failureReason">{{ row.statusLabel }}</span>
                  <span class="mono muted">{{ row.date }}</span>
                  <span class="mono muted" title="Fin de la durée de conservation : la purge quotidienne supprime le contrat">{{ row.expires }}</span>
                </a>
                <div class="row-actions">
                  <button class="btn ghost icon-only" type="button" [attr.aria-label]="'Supprimer ' + row.title"
                          [attr.title]="'Supprimer'" [disabled]="deleting() !== null" (click)="confirming.set(row.id)">
                    <app-icon name="trash" />
                  </button>
                </div>
                @if (confirming() === row.id) {
                  <div class="row-actions confirm" role="group" [attr.aria-label]="'Supprimer ' + row.title + ' ?'">
                    <button class="btn danger" type="button" [disabled]="deleting() === row.id" (click)="remove(row)">
                      {{ deleting() === row.id ? 'Suppression…' : 'Supprimer' }}
                    </button>
                    <button class="btn ghost" type="button" [disabled]="deleting() === row.id" (click)="confirming.set(null)">Annuler</button>
                  </div>
                }
              </li>
            }
          </ul>
        </div>
      }

      <footer class="legal-footer">
        <p class="small muted">{{ notLegalAdvice }}</p>
        <app-legal-links />
      </footer>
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
  /** Name of the file being sent, null when idle. */
  readonly uploading = signal<string | null>(null);
  readonly dragging = signal(false);
  readonly error = signal<string | null>(null);
  /** Contract whose deletion awaits confirmation in its row. */
  readonly confirming = signal<string | null>(null);
  readonly deleting = signal<string | null>(null);
  protected readonly notLegalAdvice = NOT_LEGAL_ADVICE;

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

  pick(event: Event): void {
    const inputEl = event.target as HTMLInputElement;
    const file = inputEl.files?.[0];
    inputEl.value = '';
    if (file) this.upload(file);
  }

  onDragOver(event: DragEvent): void {
    if (this.uploading()) return;
    event.preventDefault(); // without it the browser opens the dropped file
    this.dragging.set(true);
  }

  onDrop(event: DragEvent): void {
    event.preventDefault();
    this.dragging.set(false);
    const file = event.dataTransfer?.files[0];
    if (file && !this.uploading()) this.upload(file);
  }

  /** The audit screen follows the indexing status of the new contract. */
  private upload(file: File): void {
    this.uploading.set(file.name);
    this.error.set(null);
    this.api
      .upload(file)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (contract) => this.router.navigate(['/contracts', contract.id]),
        error: (e: unknown) => {
          this.uploading.set(null);
          this.error.set(errorMessage(e));
        },
      });
  }

  /** Irreversible: file, chunks and analyses are deleted with the contract. */
  remove(row: ContractRow): void {
    this.deleting.set(row.id);
    this.error.set(null);
    this.api
      .delete(row.id)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: () => this.dropRow(row.id),
        error: (e: unknown) => {
          if (e instanceof ApiError && e.status === 404) {
            this.dropRow(row.id); // already deleted, e.g. from another tab
            return;
          }
          this.deleting.set(null);
          this.error.set(errorMessage(e));
        },
      });
  }

  private dropRow(id: string): void {
    this.rows.update((rows) => rows.filter((r) => r.id !== id));
    this.deleting.set(null);
    this.confirming.set(null);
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
    failureReason: c.failureReason,
    date: formatDate(c.createdAt),
    expires: formatDay(c.expiresAt),
  };
}
