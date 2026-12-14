import { ChangeDetectionStrategy, Component, DestroyRef, inject, input, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { FormsModule } from '@angular/forms';
import { Router, RouterLink } from '@angular/router';
import { errorMessage } from '../api';
import { Icon } from '../icon';
import { AuthService } from './auth.service';

@Component({
  selector: 'app-login',
  imports: [FormsModule, RouterLink, Icon],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="public login">
      <aside class="login-aside">
        <a class="wordmark" routerLink="/"><span class="mark" aria-hidden="true"></span>Cloze</a>
        <div class="login-claims">
          <p class="login-quote">Chaque terme clé et chaque risque, relié à la ligne exacte du document</p>
          <ul>
            <li><span class="mono">organization_id</span>Vos contrats ne sont visibles que de votre organisation</li>
            <li><span class="mono">VERIFIED</span>Chaque citation est retrouvée dans le texte source, ou signalée</li>
            <li><span class="mono">INSUFFICIENT_EVIDENCE</span>Sans passage pertinent, Cloze refuse de répondre</li>
          </ul>
        </div>
        <a class="back" routerLink="/"><app-icon name="back" />Retour à l’accueil</a>
      </aside>

      <main class="login-main">
        <form class="login-form" (ngSubmit)="submit()" [attr.aria-busy]="busy()">
          <h1>Connexion</h1>
          <p class="muted">Accédez aux contrats de votre organisation</p>

          <label class="field">
            <span>E-mail</span>
            <input name="email" type="email" autocomplete="username" required [(ngModel)]="email"
                   [attr.aria-invalid]="error() ? true : null" [attr.aria-describedby]="error() ? 'login-error' : null" />
          </label>
          <label class="field">
            <span>Mot de passe</span>
            <input name="password" type="password" autocomplete="current-password" required [(ngModel)]="password"
                   [attr.aria-invalid]="error() ? true : null" [attr.aria-describedby]="error() ? 'login-error' : null" />
          </label>

          @if (error(); as message) {
            <p id="login-error" class="callout error" role="alert"><app-icon name="alert" />{{ message }}</p>
          }
          <button class="btn primary large" type="submit" [disabled]="busy() || !email() || !password()">
            {{ busy() ? 'Connexion…' : 'Se connecter' }}
          </button>
          @if (returnUrl(); as url) {
            @if (url !== '/') {
              <p class="muted small">Vous reviendrez à la page demandée après connexion</p>
            }
          }
          <p class="muted small">Pas encore de compte ? <a class="inline" routerLink="/register">Créer un compte</a></p>
        </form>
      </main>
    </div>
  `,
})
export class LoginPage {
  private readonly auth = inject(AuthService);
  private readonly router = inject(Router);
  private readonly destroyRef = inject(DestroyRef);

  /** Set by the guard or the 401 handler: where to go back after login. */
  readonly returnUrl = input<string>();

  readonly email = signal('');
  readonly password = signal('');
  readonly busy = signal(false);
  readonly error = signal<string | null>(null);

  submit(): void {
    this.busy.set(true);
    this.error.set(null);
    this.auth
      .login(this.email().trim(), this.password())
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: () => this.router.navigateByUrl(this.safeReturnUrl()),
        error: (e: unknown) => {
          this.busy.set(false);
          this.error.set(errorMessage(e));
        },
      });
  }

  /** Only paths of this app: a crafted ?returnUrl=https://… must not redirect elsewhere. */
  private safeReturnUrl(): string {
    const url = this.returnUrl();
    return url && url.startsWith('/') && !url.startsWith('//') && !url.startsWith('/login') ? url : '/';
  }
}
