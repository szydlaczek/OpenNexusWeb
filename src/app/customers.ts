import { Component, DestroyRef, inject, signal } from '@angular/core';
import { AvButton } from 'avero-ui/button';
import { AvMessage } from 'avero-ui/message';
import { Session } from './session';

@Component({
  selector: 'app-customers',
  imports: [AvButton, AvMessage],
  styles: 'section { display: grid; justify-items: start; gap: 1rem; overflow-wrap: anywhere }',
  template: `
    <h1>Klienci</h1>
    <section>
      @switch (session.state()) {
        @case ('unconfigured') {
          <av-message severity="info" text="Brak konfiguracji logowania dla tego adresu." />
        }
        @case ('authenticated') {
          <button avButton variant="secondary" (click)="session.logout()">Wyloguj się</button>
          @let result = page();
          @if (result === 'denied') {
            <av-message severity="warn" text="Brak uprawnień do odczytu klientów w tej firmie." />
          } @else if (result === 'error') {
            <av-message severity="error" text="Nie udało się pobrać klientów." />
          } @else if (result === null) {
            <p role="status">Pobieranie klientów…</p>
          } @else if (!result.length) {
            <p role="status">Brak klientów.</p>
          } @else {
            <ul aria-label="Pierwszych 20 klientów">
              @for (customer of result; track customer.id) { <li>{{ customer.name }}</li> }
            </ul>
          }
          @if (result !== null) { <button avButton (click)="load()">Odśwież</button> }
        }
        @default {
          @switch (session.state()) {
            @case ('expired') {
              <av-message severity="warn" text="Sesja wygasła. Zaloguj się ponownie." />
            }
            @case ('failed') {
              <av-message severity="error" text="Nie udało się potwierdzić sesji. Spróbuj ponownie." />
            }
            @default { <p>Zaloguj się, aby zobaczyć klientów swojej firmy.</p> }
          }
          <button avButton (click)="session.login()">Zaloguj się</button>
        }
      }
    </section>
  `,
})
export class Customers {
  protected readonly session = inject(Session);
  protected readonly page = signal<Awaited<ReturnType<Session['customers']>> | 'error'>(null);
  private readonly request = new AbortController();

  constructor() {
    inject(DestroyRef).onDestroy(() => this.request.abort());
    if (this.session.state() === 'authenticated') void this.load();
  }

  protected async load() {
    this.page.set(null);
    try {
      this.page.set(await this.session.customers(this.request.signal));
    } catch {
      if (!this.request.signal.aborted) this.page.set('error');
    }
  }
}
