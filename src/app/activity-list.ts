import { Component, DestroyRef, inject, input, signal } from '@angular/core';
import { AvButton } from 'avero-ui/button';
import { AvMessage } from 'avero-ui/message';
import { ActivityFilters, ActivityKind, ActivityListPage, ActivityRow, ActivityStatus, openTask, Session, validUtcDay } from './session';

@Component({
  selector: 'app-activity-list',
  imports: [AvButton, AvMessage],
  styleUrl: './customers.scss',
  styles: ':host { width: 100%; }',
  template: `
    <section>
      <div class="filters">
        <label>Rodzaj
          <select [disabled]="completing()" #kind (change)="filter(kind.value, status.value)">
            <option value="">Wszystkie</option>
            @for (key of kindKeys; track key) { <option [value]="key">{{ kinds[key] }}</option> }
          </select>
        </label>
        <label>Status
          <select [disabled]="completing()" #status (change)="filter(kind.value, status.value)">
            <option value="">Wszystkie</option>
            @for (key of statusKeys; track key) { <option [value]="key">{{ statuses[key] }}</option> }
          </select>
        </label>
        @if (customer() === null) {
          <label>Termin do (UTC)
            <input #day type="date" min="0001-01-01" max="9999-12-31" [disabled]="completing()"
              aria-describedby="due-help" [attr.aria-invalid]="invalidDay()" (input)="filterDay(day)" />
          </label>
          <small id="due-help">Do końca wybranego dnia UTC włącznie. Pomija aktywności bez terminu.</small>
        }
      </div>
      <div role="status">
        @if (completing()) { Oznaczanie zadania jako ukończone… }
        @else if (completed()) { Oznaczono zadanie jako ukończone. }
      </div>
      @let result = page();
      @if (invalidDay()) {
        <p role="alert">Podaj poprawną datę lub wyczyść pole terminu.</p>
      } @else if (result === null) {
        <p role="status">Pobieranie aktywności…</p>
      } @else if (result === 'denied') {
        <av-message severity="warn" text="Brak uprawnień do odczytu aktywności." />
      } @else if (result === 'review') {
        <p role="alert">{{ warning() }} Odśwież listę i sprawdź aktualny stan zadania.</p>
        <button avButton (click)="load()">Odśwież</button>
      } @else if (result === 'error') {
        <av-message severity="error" text="Nie udało się pobrać aktywności." />
        <button avButton (click)="load()">Spróbuj ponownie</button>
      } @else {
        @if (!result.totalCount) {
          <p role="status">Brak aktywności dla wybranych kryteriów.</p>
        } @else {
          @if (result.page > pages(result)) {
            <p role="status">Strona {{ result.page }} jest już pusta. Wróć na poprzednią stronę.</p>
          } @else {
            <p role="status">Liczba aktywności: {{ result.totalCount }} · Strona {{ result.page }} z {{ pages(result) }}</p>
          }
          <ul aria-label="Aktywności">
            @for (activity of result.items; track activity.id) {
              <li>
                <div>
                  <strong>{{ activity.subject }}</strong>
                  <div>{{ kinds[activity.kind] }}</div>
                  @if (activity.dueAt; as date) {
                    <div>Termin: <time [attr.datetime]="date">{{ due(date) }} UTC</time></div>
                  }
                </div>
                <span>{{ statuses[activity.status] }}</span>
                @if (allowed() && openTask(activity)) {
                  <button avButton variant="secondary" [disabled]="completing() || creating()"
                    [attr.aria-label]="'Oznacz jako ukończone: ' + activity.subject"
                    (click)="complete(activity)">Oznacz jako ukończone</button>
                }
              </li>
            }
          </ul>
          @if (pages(result) > 1 || result.page > 1) {
            <nav aria-label="Strony aktywności">
              <button avButton variant="secondary" [disabled]="completing() || result.page === 1"
                (click)="load(result.page - 1)">Poprzednia</button>
              <button avButton [disabled]="completing() || result.page >= pages(result)"
                (click)="load(result.page + 1)">Następna</button>
            </nav>
          }
        }
        <button avButton variant="secondary" [disabled]="completing()" (click)="load()">Odśwież</button>
      }
    </section>
  `,
})
export class ActivityList {
  readonly customer = input.required<{ id: string } | null>();
  readonly creating = input(false);
  readonly completing = signal(false);
  protected readonly openTask = openTask;
  protected readonly allowed = signal(false);
  protected readonly completed = signal(false);
  protected readonly warning = signal('');
  protected readonly page = signal<ActivityListPage | 'denied' | 'error' | 'review' | null>(null);
  private readonly session = inject(Session);
  private readonly revision = this.session.identityRevision();
  protected readonly kinds: Record<ActivityKind, string> = {
    Note: 'Notatka', Task: 'Zadanie', Call: 'Rozmowa', Meeting: 'Spotkanie',
  };
  protected readonly statuses: Record<ActivityStatus, string> = {
    Planned: 'Zaplanowana', InProgress: 'W toku', Completed: 'Zakończona', Cancelled: 'Anulowana',
  };
  protected readonly kindKeys = Object.keys(this.kinds) as ActivityKind[];
  protected readonly statusKeys = Object.keys(this.statuses) as ActivityStatus[];
  private readonly formatter = new Intl.DateTimeFormat('pl-PL', {
    dateStyle: 'medium', timeStyle: 'short', timeZone: 'UTC',
  });
  readonly filters = signal<ActivityFilters>({ kind: '', status: '', dueDay: '' });
  protected readonly invalidDay = signal(false);
  private request?: AbortController;
  private current = 1;

  constructor() {
    inject(DestroyRef).onDestroy(() => this.request?.abort());
  }

  ngOnInit() {
    void this.load();
  }

  protected due(date: string) {
    return this.formatter.format(new Date(date));
  }

  protected filter(kind: string, status: string) {
    this.filters.update(filters => ({ ...filters, kind, status }));
    void this.load(1);
  }

  protected filterDay(input: HTMLInputElement) {
    const dueDay = input.value;
    const invalid = !input.validity.valid || (dueDay !== '' && !validUtcDay(dueDay));
    this.invalidDay.set(invalid);
    this.filters.update(filters => ({ ...filters, dueDay: invalid ? '' : dueDay }));
    void this.load(1);
  }

  protected pages(result: ActivityListPage) {
    return Math.ceil(result.totalCount / result.pageSize);
  }

  protected async complete(row: ActivityRow) {
    const page = this.page();
    const request = this.request;
    if (!page || typeof page === 'string' || !page.items.includes(row) || !request || request.signal.aborted ||
        this.customer() !== null || !this.allowed() || !openTask(row) || this.creating() || this.completing() ||
        this.session.identityRevision() !== this.revision || this.session.state() !== 'authenticated') return;
    this.completing.set(true);
    this.completed.set(false);
    const status = await this.session.completeTask(row, request.signal).catch(() => undefined);
    if (request.signal.aborted || this.session.identityRevision() !== this.revision) return;
    this.completing.set(false);
    if (status === 200) {
      void this.load(this.current, true);
      return;
    }
    this.allowed.set(false);
    this.warning.set(status === 409 ? 'Konflikt wersji lub stanu zadania.' :
      status === 403 ? 'Brak uprawnień do ukończenia zadania.' :
      status === 404 ? 'Nie znaleziono zadania lub operacja jest niedostępna.' :
      'Nie udało się potwierdzić ukończenia zadania.');
    this.page.set('review');
  }

  async load(page = this.current, completed = false) {
    if (this.completing()) return;
    this.completed.set(completed);
    this.allowed.set(false);
    this.request?.abort();
    this.current = page;
    this.page.set(null);
    if (this.invalidDay()) return;
    const request = this.request = new AbortController();
    try {
      const customer = this.customer();
      const { kind, status } = this.filters();
      const result = customer === null
        ? await this.session.allActivities(page, this.filters(), request.signal)
        : await this.session.activities(customer.id, page, kind, status, request.signal);
      if (request.signal.aborted) return;
      this.page.set(result);
      if (customer === null && result && result !== 'denied' && result.items.some(openTask)) {
        const allowed = await this.session.canCompleteTasks(request.signal).catch(() => false);
        if (!request.signal.aborted && this.session.identityRevision() === this.revision) this.allowed.set(allowed);
      }
    } catch {
      if (!request.signal.aborted) this.page.set('error');
    }
  }
}
