import { ChangeDetectionStrategy, Component, DestroyRef, computed, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { FormsModule } from '@angular/forms';
import { Router, RouterLink } from '@angular/router';
import { ApiError, errorMessage } from '../api';
import { Icon } from '../icon';
import { AuthService } from './auth.service';

/** Same limits as RegisterRequest on the backend: 12 characters, 72 UTF-8 bytes (BCrypt). */
const MIN_PASSWORD = 12;
const MAX_PASSWORD_BYTES = 72;
const EMAIL = /^[^\s@]+@[^\s@]+$/;

@Component({
  selector: 'app-register',
  imports: [FormsModule, RouterLink, Icon],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="public login">
      <aside class="login-aside">
        <a class="wordmark" routerLink="/"><span class="mark" aria-hidden="true"></span>Cloze</a>
        <div class="login-claims">
          <p class="login-quote">Un espace privé pour votre cabinet, prêt en une minute</p>
          <ul>
            <li><span class="mono">organization_id</span>Une organisation est créée pour vous, isolée de toutes les autres</li>
            <li><span class="mono">bcrypt</span>Votre mot de passe n’est jamais stocké en clair</li>
          </ul>
        </div>
        <a class="back" routerLink="/"><app-icon name="back" />Retour à l’accueil</a>
      </aside>

      <main class="login-main">
        <form class="login-form" (ngSubmit)="submit()" [attr.aria-busy]="busy()">
          <h1>Créer un compte</h1>
          <p class="muted">Une nouvelle organisation, dont vous serez le premier membre</p>

          <!-- no autocomplete="organization": Chrome's address autofill erased the typed name on a second sign-up -->
          <label class="field">
            <span>Organisation</span>
            <input name="organizationName" required maxlength="200" [(ngModel)]="organizationName"
                   placeholder="Cabinet, société ou nom de freelance" />
          </label>
          <label class="field">
            <span>E-mail</span>
            <input name="email" type="email" autocomplete="email" required maxlength="320" [(ngModel)]="email"
                   (blur)="emailTouched.set(true)"
                   [attr.aria-invalid]="emailError() || taken() ? true : null"
                   [attr.aria-describedby]="emailError() ? 'email-hint' : taken() ? 'register-error' : null" />
            @if (emailError()) {
              <small id="email-hint" class="invalid">Adresse e-mail invalide</small>
            }
          </label>
          <label class="field">
            <span>Mot de passe</span>
            <input name="password" type="password" autocomplete="new-password" required [(ngModel)]="password"
                   [attr.aria-invalid]="passwordError() ? true : null" aria-describedby="password-hint" />
            <small id="password-hint" [class.invalid]="passwordError()">{{ passwordError() ?? '12 caractères minimum' }}</small>
          </label>

          @if (error(); as message) {
            <p id="register-error" class="callout error" role="alert">
              <app-icon name="alert" />
              <span>{{ message }} @if (taken()) {<a class="inline" routerLink="/login">Se connecter</a>}</span>
            </p>
          }
          <button class="btn primary large" type="submit" [disabled]="busy() || !valid()">
            {{ busy() ? 'Création…' : 'Créer le compte' }}
          </button>
          <p class="muted small">
            En créant un compte, vous acceptez les <a class="inline" routerLink="/legal/cgu">conditions d’utilisation</a>
            et la <a class="inline" routerLink="/legal/confidentialite">politique de confidentialité</a>.
          </p>
          <p class="muted small">Déjà un compte ? <a class="inline" routerLink="/login">Se connecter</a></p>
        </form>
      </main>
    </div>
  `,
})
export class RegisterPage {
  private readonly auth = inject(AuthService);
  private readonly router = inject(Router);
  private readonly destroyRef = inject(DestroyRef);

  readonly organizationName = signal('');
  readonly email = signal('');
  readonly password = signal('');
  readonly emailTouched = signal(false);
  readonly busy = signal(false);
  readonly error = signal<string | null>(null);
  readonly taken = signal(false);

  readonly emailError = computed(() => this.emailTouched() && !EMAIL.test(this.email().trim()));
  readonly passwordError = computed(() => {
    const password = this.password();
    if (password && password.length < MIN_PASSWORD) return `12 caractères minimum (${password.length} saisis)`;
    if (new TextEncoder().encode(password).length > MAX_PASSWORD_BYTES) return 'Mot de passe trop long';
    return null;
  });
  readonly valid = computed(
    () => !!this.organizationName().trim() && EMAIL.test(this.email().trim()) && !!this.password() && !this.passwordError(),
  );

  submit(): void {
    this.busy.set(true);
    this.error.set(null);
    this.taken.set(false);
    this.auth
      .register({ email: this.email().trim(), password: this.password(), organizationName: this.organizationName().trim() })
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: () => this.router.navigateByUrl('/'),
        error: (e: unknown) => {
          this.busy.set(false);
          const conflict = e instanceof ApiError && e.status === 409;
          this.taken.set(conflict);
          this.error.set(conflict ? 'Un compte existe déjà pour cet e-mail.' : errorMessage(e));
        },
      });
  }
}
