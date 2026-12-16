import { Component, DOCUMENT, inject, signal } from '@angular/core';
import { RouterLink, RouterLinkActive, RouterOutlet } from '@angular/router';
import { AvButton } from 'avero-ui/button';
import { Session } from './session';

@Component({
  selector: 'app-root',
  imports: [RouterLink, RouterLinkActive, RouterOutlet, AvButton],
  template: `
    <header>
      <a routerLink="/" class="brand">
        <svg width="28" height="28" viewBox="0 0 28 28" aria-hidden="true">
          <path fill="currentColor" d="M0 0h12v12H0zm16 16h12v12H16zM0 16h12v12H0z"/>
          <circle cx="22" cy="6" r="6" fill="currentColor"/>
        </svg>
        OpenNexus
      </a>
      <nav aria-label="Główna">
        <a routerLink="/" routerLinkActive="active" [routerLinkActiveOptions]="{ exact: true }"
           ariaCurrentWhenActive="page">Strona główna</a>
        <a routerLink="/customers" routerLinkActive="active" ariaCurrentWhenActive="page">Klienci</a>
        @if (session.state() === 'authenticated') {
          <a routerLink="/contacts" routerLinkActive="active" ariaCurrentWhenActive="page">Kontakty</a>
          <a routerLink="/activities" routerLinkActive="active" ariaCurrentWhenActive="page">Aktywności</a>
          <a routerLink="/opportunities" routerLinkActive="active" ariaCurrentWhenActive="page">Szanse sprzedaży</a>
          <a routerLink="/pipelines" routerLinkActive="active" ariaCurrentWhenActive="page">Lejki sprzedaży</a>
          <a routerLink="/search" routerLinkActive="active" ariaCurrentWhenActive="page">Szukaj</a>
        }
      </nav>
      <button avButton variant="secondary" aria-label="Tryb ciemny" title="Tryb ciemny"
              [attr.aria-pressed]="dark()" (click)="toggleTheme()">
        <svg width="20" height="20" viewBox="0 0 24 24" aria-hidden="true">
          <path d="M21 14A9 9 0 0 1 10 3a9.1 9.1 0 1 0 11 11Z"
                stroke="currentColor" stroke-width="2" [attr.fill]="dark() ? 'currentColor' : 'none'"/>
        </svg>
      </button>
    </header>
    <main><router-outlet /></main>
  `,
  styleUrl: './app.scss',
})
export class App {
  protected readonly session = inject(Session);
  private readonly root = inject(DOCUMENT).documentElement;
  protected readonly dark = signal(false);

  protected toggleTheme() {
    this.dark.update(value => !value);
    this.root.dataset['theme'] = this.dark() ? 'dark' : 'light';
  }
}
