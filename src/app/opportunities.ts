import { Component, DestroyRef, effect, inject, input, signal } from '@angular/core';
import { AvButton } from 'avero-ui/button';
import { AvMessage } from 'avero-ui/message';
import { OpportunityStatus, lossReason, OpportunityDetail, OpportunityPage, OpportunityRow, Session, validRecordId } from './session';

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
            <p role="status">Zapisywanie statusu…</p>
          } @else if (view === 'conflict' || view === 'uncertain' || view === 'forbidden' || view === 'rejected') {
            @if (view === 'conflict') {
              <p role="alert">Szansa uległa zmianie. Odśwież szczegóły i sprawdź aktualny status przed decyzją.</p>
            } @else if (view === 'rejected') {
              <p role="alert">Nie otwarto szansy. Sprawdź, czy lejek i etap są nadal aktywne.</p>
            } @else if (view === 'forbidden') {
              <p role="alert">Brak uprawnień do zmiany statusu szansy.</p>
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
            @if (view.lostReason) {
              <p>Przyczyna przegranej</p>
              <p class="description lost-reason">{{ view.lostReason }}</p>
            }
            @if (confirming(); as target) {
              @if (target === 'Open') {
                <p>Czy otworzyć szansę ponownie? Prawdopodobieństwo wróci do wartości etapu. Data zamknięcia i przyczyna przegranej zostaną usunięte.</p>
              } @else {
                <p>Czy oznaczyć tę szansę jako {{ target === 'Won' ? 'wygraną' : 'przegraną' }}? Spowoduje to jej zamknięcie.</p>
              }
              @if (target === 'Lost') {
                <label>Przyczyna przegranej (wymagana, do 1000 znaków)
                  <textarea #draft required autocomplete="off" spellcheck="false" rows="4"
                    [value]="reason" (input)="reason = draft.value; invalid.set(false)"></textarea>
                </label>
                @if (invalid()) { <p role="alert">Sprawdź przyczynę. Wpisz od 1 do 1000 znaków.</p> }
              }
              <div class="actions">
                <button avButton (click)="transition(view)">{{ confirmations[target] }}</button>
                <button avButton variant="secondary" (click)="cancel()">Anuluj</button>
              </div>
            } @else {
              @for (action of view.actions; track action) {
                <button avButton (click)="confirming.set(action)">{{ labels[action] }}</button>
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
  protected readonly detail = signal<OpportunityDetail | 'saving' | 'conflict' | 'uncertain' | 'forbidden' | 'rejected' | 'loading' | 'missing' | 'error' | null>(null);
  protected readonly labels = { Open: 'Otwórz ponownie', Won: 'Oznacz jako wygraną', Lost: 'Oznacz jako przegraną' };
  protected readonly confirmations = { Open: 'Potwierdź ponowne otwarcie', Won: 'Potwierdź wygraną', Lost: 'Potwierdź przegraną' };
  protected readonly confirming = signal<OpportunityStatus | null>(null);
  protected readonly invalid = signal(false);
  protected reason = '';
  protected selectedId = '';
  protected status: OpportunityRow['status'] | '' = '';
  protected current = 1;
  private revision = 0;
  private request?: AbortController;

  constructor() {
    effect(() => {
      this.revision = this.session.identityRevision();
      this.selectedId = '';
      this.cancel();
      this.status = '';
      this.detail.set(null);
      this.request?.abort();
      this.page.set(null);
      if (this.session.state() === 'authenticated') void this.load(1);
    });
    inject(DestroyRef).onDestroy(() => { this.request?.abort(); this.cancel(); });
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

  protected cancel() {
    this.confirming.set(null);
    this.invalid.set(false);
    this.reason = '';
  }

  protected async transition(item: OpportunityDetail) {
    const target = this.confirming();
    if (!this.currentSession() || !target || this.detail() !== item || item.id !== this.selectedId ||
        !item.actions.includes(target)) return;
    if (target === 'Lost' && !lossReason(this.reason)) return this.invalid.set(true);
    this.detail.set('saving');
    const request = this.request = new AbortController();
    const result = await this.session.transitionOpportunity(item, target, this.reason, request.signal, this.pipeline()?.id ?? null)
      .catch(() => 'uncertain' as const);
    if (request.signal.aborted || !this.currentSession()) return;
    if (result === 'invalid') {
      this.invalid.set(true);
      this.detail.set(item);
      return;
    }
    this.cancel();
    if (result === 'saved') await this.read(item.id);
    else this.detail.set(result);
  }

  protected async read(id: string) {
    if (!this.currentSession() || !validRecordId(id) || id !== this.selectedId) return;
    this.cancel();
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
    this.cancel();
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
