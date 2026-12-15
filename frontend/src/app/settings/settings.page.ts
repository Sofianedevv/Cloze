import { ChangeDetectionStrategy, Component, DestroyRef, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { FormsModule } from '@angular/forms';
import { Router, RouterLink } from '@angular/router';
import { Observable } from 'rxjs';
import { OrganizationResponse, errorMessage } from '../api';
import { AuthService } from '../auth/auth.service';
import { Icon } from '../icon';
import { LegalLinks } from '../legal/legal-links';
import { OrganizationApi } from './organization-api.service';

/** Same bounds as OrganizationController (and the V8 check). */
export const MIN_RETENTION_DAYS = 30;
export const MAX_RETENTION_DAYS = 3650;

type Erasure = 'account' | 'organization';

@Component({
  selector: 'app-settings',
  imports: [RouterLink, FormsModule, Icon, LegalLinks],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <header class="topbar">
      <a class="btn ghost icon-only" routerLink="/" aria-label="Retour aux contrats"><app-icon name="back" /></a>
      <a class="wordmark" routerLink="/">Cloze</a>
    </header>

    <main class="page narrow">
      <h1>Paramètres</h1>

      @if (loadError(); as message) {
        <p class="callout error" role="alert"><app-icon name="alert" />{{ message }}</p>
      }

      <section class="panel">
        <h2>Conservation des contrats</h2>
        @if (org(); as o) {
          <p class="muted">
            Chaque contrat de <strong>{{ o.name }}</strong> est supprimé avec son fichier, son texte indexé et ses analyses
            {{ o.retentionDays }} jours après son dépôt, par une purge quotidienne. Réduire la durée s’applique aussi aux
            contrats déjà déposés : ceux qui la dépassent partent à la purge suivante.
          </p>
          <form class="inline-form" (ngSubmit)="saveRetention()">
            <label class="field">
              Durée en jours
              <input class="mono" type="number" name="retentionDays" required [min]="min" [max]="max" step="1"
                     [ngModel]="retention()" (ngModelChange)="retention.set($event)" [disabled]="savingRetention()" />
              <small>Entre {{ min }} et {{ max }} jours</small>
            </label>
            <button class="btn primary" type="submit" [disabled]="savingRetention() || !retentionValid() || retention() === o.retentionDays">
              {{ savingRetention() ? 'Enregistrement…' : 'Enregistrer' }}
            </button>
          </form>
          @if (retentionMessage(); as message) {
            <p class="small" [class.error]="retentionFailed()" role="status">{{ message }}</p>
          }
        } @else if (!loadError()) {
          <p class="muted" role="status">Chargement…</p>
        }
      </section>

      <section class="panel">
        <h2>Données et documents juridiques</h2>
        <p class="muted">Ce que Cloze conserve, ce qui est envoyé au fournisseur IA, et vos droits.</p>
        <app-legal-links />
      </section>

      <section class="panel danger-zone">
        <h2>Suppression définitive</h2>
        <p class="muted">
          Vous êtes le seul membre de l’organisation : supprimer votre compte supprime aussi l’organisation, tous ses
          contrats, analyses et règles. Rien ne peut être récupéré ensuite.
        </p>

        @if (erasing(); as kind) {
          <form class="erase-form" (ngSubmit)="erase(kind)">
            <p><strong>{{ kind === 'account' ? 'Supprimer mon compte' : 'Supprimer l’organisation' }}</strong> : confirmez avec votre mot de passe.</p>
            <!-- gives password managers the account, so they do not fill the organization name with a saved email -->
            <input class="sr-only" type="email" name="username" autocomplete="username" tabindex="-1" aria-hidden="true"
                   readonly [value]="auth.email() ?? ''" />
            @if (kind === 'organization') {
              <label class="field">
                Nom de l’organisation, tel quel{{ org() ? ' : ' + org()!.name : '' }}
                <input type="text" name="organizationName" required autocomplete="off" [(ngModel)]="confirmName" [disabled]="erasePending()" />
              </label>
            }
            <label class="field">
              Mot de passe
              <input type="password" name="password" required autocomplete="current-password" [(ngModel)]="password" [disabled]="erasePending()" />
            </label>
            @if (eraseError(); as message) {
              <p class="callout error" role="alert"><app-icon name="alert" />{{ message }}</p>
            }
            <div class="form-actions">
              <button class="btn danger" type="submit" [disabled]="erasePending() || !password || (kind === 'organization' && !confirmName.trim())">
                {{ erasePending() ? 'Suppression…' : 'Supprimer définitivement' }}
              </button>
              <button class="btn ghost" type="button" [disabled]="erasePending()" (click)="cancelErase()">Annuler</button>
            </div>
          </form>
        } @else {
          <div class="form-actions">
            <button class="btn ghost" type="button" (click)="startErase('account')">Supprimer mon compte…</button>
            <button class="btn ghost" type="button" (click)="startErase('organization')">Supprimer l’organisation…</button>
          </div>
        }
      </section>
    </main>
  `,
})
export class SettingsPage {
  private readonly api = inject(OrganizationApi);
  protected readonly auth = inject(AuthService);
  private readonly router = inject(Router);
  private readonly destroyRef = inject(DestroyRef);

  readonly org = signal<OrganizationResponse | null>(null);
  readonly loadError = signal<string | null>(null);
  readonly retention = signal<number | null>(null);
  readonly savingRetention = signal(false);
  readonly retentionMessage = signal<string | null>(null);
  readonly retentionFailed = signal(false);
  /** Erasure form shown, null while only the buttons are: two steps before anything is deleted. */
  readonly erasing = signal<Erasure | null>(null);
  readonly erasePending = signal(false);
  readonly eraseError = signal<string | null>(null);
  protected password = '';
  protected confirmName = '';

  protected readonly min = MIN_RETENTION_DAYS;
  protected readonly max = MAX_RETENTION_DAYS;

  constructor() {
    this.api
      .get()
      .pipe(takeUntilDestroyed())
      .subscribe({
        next: (org) => {
          this.org.set(org);
          this.retention.set(org.retentionDays);
        },
        error: (e: unknown) => this.loadError.set(errorMessage(e)),
      });
  }

  retentionValid(): boolean {
    const days = this.retention();
    return days !== null && Number.isInteger(days) && days >= MIN_RETENTION_DAYS && days <= MAX_RETENTION_DAYS;
  }

  saveRetention(): void {
    const days = this.retention();
    if (days === null || !this.retentionValid()) return;
    this.savingRetention.set(true);
    this.retentionMessage.set(null);
    this.api
      .updateRetention(days)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (org) => {
          this.org.set(org);
          this.savingRetention.set(false);
          this.retentionFailed.set(false);
          this.retentionMessage.set(`Durée enregistrée : ${org.retentionDays} jours`);
        },
        error: (e: unknown) => {
          this.savingRetention.set(false);
          this.retentionFailed.set(true);
          this.retentionMessage.set(errorMessage(e));
        },
      });
  }

  startErase(kind: Erasure): void {
    this.password = '';
    this.confirmName = '';
    this.eraseError.set(null);
    this.erasing.set(kind);
  }

  cancelErase(): void {
    this.erasing.set(null);
    this.password = '';
    this.confirmName = '';
  }

  /** On success the session is over: its token is refused from now on. */
  erase(kind: Erasure): void {
    const call: Observable<void> =
      kind === 'account' ? this.api.deleteAccount(this.password) : this.api.deleteOrganization(this.password, this.confirmName);
    this.erasePending.set(true);
    this.eraseError.set(null);
    call.pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
      next: () => {
        this.auth.logout();
        this.router.navigate(['/']);
      },
      error: (e: unknown) => {
        this.erasePending.set(false);
        this.eraseError.set(errorMessage(e));
      },
    });
  }
}
