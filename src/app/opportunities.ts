import { Component, DestroyRef, effect, inject, input, signal } from '@angular/core';
import { AvButton } from 'avero-ui/button';
import { AvMessage } from 'avero-ui/message';
import { OpportunityDetail, OpportunityPage, OpportunityRow, Session, validRecordId } from './session';

@Component({
  selector: 'app-opportunities',
  imports: [AvButton, AvMessage],
  styleUrl: './customers.scss',
  styles: '.description { white-space: pre-wrap; }',
  template: `
    <h1>Szanse sprzedaży</h1>
    <section>
      @if (session.state() === 'authenticated') {
        <button avButton variant="secondary" (click)="session.logout()">Wyloguj się</button>
        @let result = page();
        @if (!detail() && result !== 'denied') {
          <label>Status
            <select #filter [value]="status" (change)="changeStatus(filter.value)">
              <option value="">Wszystkie</option>
              <option value="Open">Otwarte</option>
              <option value="Won">Wygrane</option>
              <option value="Lost">Przegrane</option>
            </select>
          </label>
        }
        @if (detail(); as view) {
          <button avButton variant="secondary" [disabled]="view === 'saving'" (click)="load(current)">Wróć do szans sprzedaży</button>
          @if (view === 'saving') {
            <p role="status">Zapisywanie wygranej…</p>
          } @else if (view === 'conflict' || view === 'uncertain' || view === 'forbidden') {
            @if (view === 'conflict') {
              <p role="alert">Szansa uległa zmianie. Odśwież szczegóły i sprawdź aktualny status przed decyzją.</p>
            } @else if (view === 'forbidden') {
              <p role="alert">Brak uprawnień do oznaczenia szansy jako wygranej.</p>
            } @else {
              <p role="alert">Nie udało się potwierdzić zapisu. Sprawdź aktualny status szansy.</p>
            }
            <button avButton (click)="read(selectedId)">Odśwież szczegóły</button>
          } @else if (view === 'loading') {
            <p role="status">Pobieranie szczegółów szansy…</p>
          } @else if (view === 'missing') {
            <p role="alert">Szansa sprzedaży jest niedostępna.</p>
          } @else if (view === 'error') {
            <p role="alert">Nie udało się pobrać szczegółów szansy.</p>
          } @else {
            <h2>{{ view.title }}</h2>
            <p>Status: {{ statuses[view.status] }}</p>
            @if (view.winVersion) {
              @if (confirming()) {
                <p>Czy oznaczyć tę szansę jako wygraną? Spowoduje to jej zamknięcie.</p>
                <div class="actions">
                  <button avButton (click)="win(view)">Potwierdź wygraną</button>
                  <button avButton variant="secondary" (click)="confirming.set(false)">Anuluj</button>
                </div>
              } @else {
                <button avButton (click)="confirming.set(true)">Oznacz jako wygraną</button>
              }
            }
            <p class="description">{{ view.description || 'Brak opisu.' }}</p>
            <p>Przewidywana data zamknięcia:
              @if (view.expectedCloseOn; as day) {
                <time [attr.datetime]="day">{{ day.split('-').reverse().join('.') }}</time>
              } @else { nie określono }
            </p>
          }
        } @else if (result === null) {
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
            <p role="status">{{ status ? 'Brak szans pasujących do wybranego statusu.' : pipeline() ? 'Brak szans w wybranym lejku.' : 'Brak szans sprzedaży w tej firmie.' }}</p>
          } @else if (result.page > count) {
            <p role="status">Ta strona jest już pusta. Wróć na poprzednią stronę.</p>
          } @else {
            <p role="status">Liczba szans: {{ result.totalCount }} · Strona {{ result.page }} z {{ count }}</p>
            <ul aria-label="Szanse sprzedaży">
              @for (item of result.items; track $index) {
                <li>
                  <strong>{{ item.title }}</strong><span>{{ statuses[item.status] }}</span>
                  @if (validRecordId(item.id)) {
                    <button avButton variant="secondary" [attr.aria-label]="'Otwórz szansę ' + item.title"
                      (click)="open(item)">Otwórz</button>
                  }
                </li>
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
  readonly pipeline = input<{ id: string; revision: number } | null>(null);
  protected readonly session = inject(Session);
  protected readonly statuses = { Open: 'Otwarta', Won: 'Wygrana', Lost: 'Przegrana' };
  protected readonly page = signal<OpportunityPage | 'denied' | 'error' | null>(null);
  protected readonly validRecordId = validRecordId;
  protected readonly detail = signal<OpportunityDetail | 'saving' | 'conflict' | 'uncertain' | 'forbidden' | 'loading' | 'missing' | 'error' | null>(null);
  protected readonly confirming = signal(false);
  protected selectedId = '';
  protected status: OpportunityRow['status'] | '' = '';
  protected current = 1;
  private revision = 0;
  private request?: AbortController;

  constructor() {
    effect(() => {
      this.revision = this.session.identityRevision();
      this.selectedId = '';
      this.confirming.set(false);
      this.status = '';
      this.detail.set(null);
      this.request?.abort();
      this.page.set(null);
      if (this.session.state() === 'authenticated') void this.load(1);
    });
    inject(DestroyRef).onDestroy(() => this.request?.abort());
  }

  protected changeStatus(value: string) {
    if (value !== '' && value !== 'Open' && value !== 'Won' && value !== 'Lost') return;
    this.status = value;
    void this.load(1);
  }

  protected pages(result: OpportunityPage) {
    return Math.ceil(result.totalCount / result.pageSize);
  }

  protected async open(item: OpportunityRow) {
    const page = this.page();
    if (!page || typeof page === 'string' || !page.items.includes(item) || !validRecordId(item.id) ||
        this.revision !== this.session.identityRevision() || this.session.state() !== 'authenticated') return;
    this.selectedId = item.id;
    await this.read(item.id);
  }

  private currentSession() {
    const scope = this.pipeline();
    return this.session.state() === 'authenticated' && this.revision === this.session.identityRevision() &&
      (!scope || scope.revision === this.revision);
  }

  protected async win(item: OpportunityDetail) {
    if (!this.currentSession() || !this.confirming() || this.detail() !== item || item.id !== this.selectedId ||
        !item.winVersion || item.status !== 'Open') return;
    this.confirming.set(false);
    this.detail.set('saving');
    const request = this.request = new AbortController();
    const result = await this.session.winOpportunity(item, request.signal, this.pipeline()?.id ?? null)
      .catch(() => 'uncertain' as const);
    if (request.signal.aborted || !this.currentSession()) return;
    if (result === 'saved') await this.read(item.id);
    else this.detail.set(result);
  }

  protected async read(id: string) {
    if (!this.currentSession() || !validRecordId(id) || id !== this.selectedId) return;
    this.confirming.set(false);
    this.request?.abort();
    const request = this.request = new AbortController();
    this.page.set(null);
    this.detail.set('loading');
    const result = await this.session.opportunity(id, request.signal, this.pipeline()?.id ?? null).catch(() => 'error' as const);
    if (request.signal.aborted || this.revision !== this.session.identityRevision() ||
        this.session.state() !== 'authenticated') return;
    if (result === 'denied') {
      this.status = '';
      this.detail.set(null);
      this.page.set('denied');
    } else {
      this.detail.set(result);
    }
  }

  protected async load(number: number) {
    this.selectedId = '';
    this.confirming.set(false);
    this.detail.set(null);
    this.request?.abort();
    const request = this.request = new AbortController();
    const revision = this.session.identityRevision();
    const scope = this.pipeline();
    if (scope && scope.revision !== revision) return;
    this.current = number;
    this.page.set(null);
    const result = await this.session.opportunities(number, this.status, request.signal, scope === null ? null : scope.id).catch(() => 'error' as const);
    if (request.signal.aborted || revision !== this.session.identityRevision() ||
        this.session.state() !== 'authenticated') return;
    if (result === 'denied') this.status = '';
    this.page.set(result);
  }
}
