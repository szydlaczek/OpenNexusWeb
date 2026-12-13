import { Component } from '@angular/core';
import { RouterLink } from '@angular/router';

@Component({
  imports: [RouterLink],
  selector: 'app-home',
  template: `
    <section>
      <div>
        <strong>Panel CRM</strong>
        <h1>Witaj w OpenNexus</h1>
        <p>Tutaj znajdziesz bazę klientów swojej firmy. Zaloguj się w sekcji Klienci, aby wyświetlić dane.</p>
        <a routerLink="/customers">Przejdź do klientów <span aria-hidden="true">→</span></a>
      </div>
      <svg viewBox="0 0 240 200" aria-hidden="true" fill="var(--av-surface)" stroke="currentColor">
        <path d="M38 54 120 100 202 54M38 146 120 100 202 146M120 20v160" stroke-width="2"/>
        <g stroke-width="3">
          <circle cx="38" cy="54" r="14"/>
          <circle cx="120" cy="20" r="14"/>
          <circle cx="202" cy="54" r="14"/>
          <circle cx="38" cy="146" r="14"/>
          <circle cx="120" cy="180" r="14"/>
          <circle cx="202" cy="146" r="14"/>
        </g>
        <circle cx="120" cy="100" r="36" fill="var(--av-primary-soft)"/>
        <circle cx="120" cy="100" r="19" fill="currentColor"/>
      </svg>
    </section>
  `,
  styleUrl: './home.scss',
})
export class Home {}
