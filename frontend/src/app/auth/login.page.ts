import { ChangeDetectionStrategy, Component, DestroyRef, inject, input, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { FormsModule } from '@angular/forms';
import { Router } from '@angular/router';
import { errorMessage } from '../api';
import { AuthService } from './auth.service';

@Component({
  selector: 'app-login',
  imports: [FormsModule],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <main class="login">
      <form class="login-card" (ngSubmit)="submit()">
        <p class="wordmark">Cloze</p>
        <h1>Audit de contrats</h1>
        <p class="lede">Chaque terme clé et chaque risque, relié à la ligne exacte du document</p>

        <label class="field">
          <span>E-mail</span>
          <input name="email" type="email" autocomplete="username" required [(ngModel)]="email" />
        </label>
        <label class="field">
          <span>Mot de passe</span>
          <input name="password" type="password" autocomplete="current-password" required [(ngModel)]="password" />
        </label>

        @if (error(); as message) {
          <p class="error" role="alert">{{ message }}</p>
        }
        <button class="btn primary" type="submit" [disabled]="busy() || !email() || !password()">
          {{ busy() ? 'Connexion…' : 'Se connecter' }}
        </button>
      </form>
    </main>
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
