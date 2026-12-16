import { Component, DestroyRef, effect, inject, signal } from '@angular/core';
import { AvButton } from 'avero-ui/button';
import { AvMessage } from 'avero-ui/message';
import { OpportunityPage, Session } from './session';

@Component({
  selector: 'app-opportunities',
  imports: [AvButton, AvMessage],
  styleUrl: './customers.scss',
  template: `
    <h1>Szanse sprzedaży</h1>
    <section>
      @if (session.state() === 'authenticated') {
        <button avButton variant="secondary" (click)="session.logout()">Wyloguj się</button>
        @let result = page();
        @if (result === null) {
          <p role="status">Pobieranie szans sprzedaży…</p>
        } @else if (result === 'denied') {
          <av-message severity="warn" text="Brak uprawnień do odczytu szans sprzedaży." />
          <button avButton (click)="load(1)">Odśwież</button>
        } @else if (result === 'error') {
          <av-message severity="error" text="Nie udało się pobrać szans sprzedaży." />
          <button avButton (click)="load(current)">Spróbuj ponownie</button>
        } @else {
          @let count = pages(result);
          @if (!result.totalCount) {
            <p role="status">Brak szans sprzedaży w tej firmie.</p>
          } @else if (result.page > count) {
            <p role="status">Ta strona jest już pusta. Wróć na poprzednią stronę.</p>
          } @else {
            <p role="status">Liczba szans: {{ result.totalCount }} · Strona {{ result.page }} z {{ count }}</p>
            <ul aria-label="Szanse sprzedaży">
              @for (item of result.items; track $index) {
                <li><strong>{{ item.title }}</strong><span>{{ statuses[item.status] }}</span></li>
              }
            </ul>
          }
          @if (count > 1 || result.page > 1) {
            <nav aria-label="Strony szans sprzedaży">
              <button avButton variant="secondary" [disabled]="result.page === 1"
                (click)="load(result.page - 1)">Poprzednia</button>
              <button avButton [disabled]="result.page >= count" (click)="load(result.page + 1)">Następna</button>
            </nav>
          }
          <button avButton variant="secondary" (click)="load(result.page)">Odśwież</button>
        }
      } @else if (session.state() === 'unconfigured') {
        <p>Brak konfiguracji logowania dla tego adresu.</p>
      } @else {
        @if (session.state() === 'expired') { <p role="alert">Sesja wygasła.</p> }
        <button avButton (click)="session.login()">Zaloguj się</button>
      }
    </section>
  `,
})
export class Opportunities {
  protected readonly session = inject(Session);
  protected readonly statuses = { Open: 'Otwarta', Won: 'Wygrana', Lost: 'Przegrana' };
  protected readonly page = signal<OpportunityPage | 'denied' | 'error' | null>(null);
  protected current = 1;
  private request?: AbortController;

  constructor() {
    effect(() => {
      this.session.identityRevision();
      this.request?.abort();
      this.page.set(null);
      if (this.session.state() === 'authenticated') void this.load(1);
    });
    inject(DestroyRef).onDestroy(() => this.request?.abort());
  }

  protected pages(result: OpportunityPage) {
    return Math.ceil(result.totalCount / result.pageSize);
  }

  protected async load(number: number) {
    this.request?.abort();
    const request = this.request = new AbortController();
    const revision = this.session.identityRevision();
    this.current = number;
    this.page.set(null);
    const result = await this.session.opportunities(number, request.signal).catch(() => 'error' as const);
    if (!request.signal.aborted && revision === this.session.identityRevision() &&
        this.session.state() === 'authenticated') this.page.set(result);
  }
}
