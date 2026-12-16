import { Component, DestroyRef, inject, input, signal } from '@angular/core';
import { AvButton } from 'avero-ui/button';
import { AvMessage } from 'avero-ui/message';
import { ActivityFilters, ActivityKind, ActivityListPage, ActivityRow, ActivityStatus, taskAction, TaskAction, Session, validRecordId, validUtcDay } from './session';
import { ActivityEdit } from './activity-edit';

type ActivityScope = { type: 'global' } | { type: 'customer'; id: string } | { type: 'contact'; id: string };

interface ActivityDetail extends ActivityRow {
  description: string | null;
  dates: { label: string; value: string }[];
}

@Component({
  selector: 'app-activity-list',
  imports: [AvButton, AvMessage, ActivityEdit],
  styleUrl: './customers.scss',
  styles: ':host { width: 100%; } .filters[hidden] { display: none; } .description { white-space: pre-wrap; }',
  template: `
    <section>
      @if (scope().type === 'global' && !detail() && page() !== 'denied') {
        <form role="search" autocomplete="off" (submit)="$event.preventDefault(); applySearch(draft())">
          <label>Szukaj w aktywnościach
            <input #phrase type="search" [value]="draft()" (input)="draft.set(phrase.value)"
              aria-describedby="search-help" [attr.aria-invalid]="draft().length > limit" [disabled]="!!pending()" />
          </label>
          <small id="search-help">Dosłowny fragment tematu lub opisu. Wielkość liter ma znaczenie. Do {{ limit }} znaków.</small>
          @if (draft().length > limit) {
            <p role="alert">Skróć frazę do {{ limit }} znaków.</p>
          } @else if (draft().trim() !== filters().search) {
            <small>Zmiana frazy czeka na zatwierdzenie.</small>
          }
          <div class="actions">
            <button avButton type="submit" [disabled]="!!pending() || draft().length > limit">Szukaj</button>
            <button avButton type="button" variant="secondary" [disabled]="!!pending()"
              (click)="applySearch('')">Wyczyść frazę</button>
          </div>
        </form>
      }
      <div class="filters" [hidden]="!!detail()">
        <label>Rodzaj
          <select [disabled]="!!pending()" #kind (change)="filter(kind.value, status.value)">
            <option value="">Wszystkie</option>
            @for (key of kindKeys; track key) { <option [value]="key">{{ kinds[key] }}</option> }
          </select>
        </label>
        <label>Status
          <select [disabled]="!!pending()" #status (change)="filter(kind.value, status.value)">
            <option value="">Wszystkie</option>
            @for (key of statusKeys; track key) { <option [value]="key">{{ statuses[key] }}</option> }
          </select>
        </label>
        @if (scope().type === 'global') {
          <label>Termin do (UTC)
            <input #day type="date" min="0001-01-01" max="9999-12-31" [disabled]="!!pending()"
              aria-describedby="due-help" [attr.aria-invalid]="invalidDay()" (input)="filterDay(day)" />
          </label>
          <small id="due-help">Do końca wybranego dnia UTC włącznie. Pomija aktywności bez terminu.</small>
        }
      </div>
      <div role="status">
        @if (pending() === 'complete') { Oznaczanie zadania jako ukończone… }
        @else if (pending() === 'reopen') { Ponowne otwieranie zadania… }
        @else if (success() === 'complete') { Oznaczono zadanie jako ukończone. }
        @else if (success() === 'reopen') { Ponownie otwarto zadanie. }
      </div>
      @let result = page();
      @if (detail(); as view) {
        <button avButton variant="secondary" [disabled]="editingSave()" (click)="load()">Wróć do aktywności</button>
        @if (saved()) { <p role="status">Zapisano zmiany aktywności.</p> }
        @if (view.record; as record) {
          <h2>{{ record.subject }}</h2>
          <p>{{ kinds[record.kind] }} · {{ statuses[record.status] }}</p>
          <p class="description">{{ record.description || 'Brak opisu.' }}</p>
          @for (date of record.dates; track date.label) {
            <p>{{ date.label }}: <time [attr.datetime]="date.value">{{ due(date.value) }} UTC</time></p>
          }
          @if (view.editable) {
            <app-activity-edit [record]="record" [(saving)]="editingSave" (reload)="read(record.id, $event)" />
          }
        } @else if (view.error) {
          <p role="alert">{{ view.error }}</p>
        } @else {
          <p role="status">Pobieranie szczegółów aktywności…</p>
        }
      } @else if (invalidDay()) {
        <p role="alert">Podaj poprawną datę lub wyczyść pole terminu.</p>
      } @else if (result === null) {
        <p role="status">Pobieranie aktywności…</p>
      } @else if (result === 'denied') {
        <av-message severity="warn" text="Brak uprawnień do odczytu aktywności." />
        @if (scope().type === 'global') {
          <button avButton (click)="load()">Odśwież</button>
        }
      } @else if (result === 'unavailable') {
        <p role="alert">Wyszukiwanie aktywności jest niedostępne. Wyczyść frazę, aby zobaczyć listę.</p>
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
                @if (scope().type === 'global' && validRecordId(activity.id)) {
                  <button avButton variant="secondary" [disabled]="!!pending() || creating()"
                    [attr.aria-label]="'Otwórz aktywność ' + activity.subject" (click)="open(activity)">Otwórz</button>
                }
                @if (availableAction(activity); as action) {
                  @let label = action === 'complete' ? 'Oznacz jako ukończone' : 'Otwórz ponownie';
                  <button avButton variant="secondary" [disabled]="!!pending() || creating()"
                    [attr.aria-label]="label + ': ' + activity.subject"
                    (click)="changeTask(activity, action)">{{ label }}</button>
                }
              </li>
            }
          </ul>
          @if (pages(result) > 1 || result.page > 1) {
            <nav aria-label="Strony aktywności">
              <button avButton variant="secondary" [disabled]="!!pending() || result.page === 1"
                (click)="load(result.page - 1)">Poprzednia</button>
              <button avButton [disabled]="!!pending() || result.page >= pages(result)"
                (click)="load(result.page + 1)">Następna</button>
            </nav>
          }
        }
        <button avButton variant="secondary" [disabled]="!!pending()" (click)="load()">Odśwież</button>
      }
    </section>
  `,
})
export class ActivityList {
  readonly scope = input.required<ActivityScope>();
  readonly creating = input(false);
  readonly pending = signal<TaskAction | null>(null);
  protected readonly editingSave = signal(false);
  protected readonly saved = signal(false);
  readonly detail = signal<{ editable?: boolean; record?: ActivityDetail; error?: string } | null>(null);
  protected readonly validRecordId = validRecordId;
  protected readonly allowed = signal<TaskAction[]>([]);
  protected readonly success = signal<TaskAction | null>(null);
  protected readonly warning = signal('');
  protected readonly page = signal<ActivityListPage | 'denied' | 'unavailable' | 'error' | 'review' | null>(null);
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
  readonly filters = signal<ActivityFilters>({ kind: '', status: '', dueDay: '', search: '' });
  protected readonly draft = signal('');
  protected readonly limit = 200;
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

  protected applySearch(value: string) {
    if (this.pending() || value.length > this.limit || this.scope().type !== 'global') return;
    this.setSearch(value.trim());
    void this.load(1);
  }

  private setSearch(search: string) {
    this.draft.set(search);
    this.filters.update(filters => ({ ...filters, search }));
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

  protected async open(row: ActivityRow) {
    const page = this.page();
    if (this.scope().type !== 'global' || this.creating() || this.pending() || !validRecordId(row.id) ||
        !page || typeof page === 'string' || !page.items.includes(row) ||
        this.session.identityRevision() !== this.revision || this.session.state() !== 'authenticated') return;
    await this.read(row.id, false);
  }

  protected async read(id: string, saved: boolean) {
    if (this.session.identityRevision() !== this.revision || this.session.state() !== 'authenticated') return;
    this.saved.set(saved);
    this.request?.abort();
    const request = this.request = new AbortController();
    this.allowed.set([]);
    this.success.set(null);
    this.page.set(null);
    this.detail.set({});
    try {
      const response = await this.session.activity(id, request.signal);
      if (!response || request.signal.aborted) return;
      if (response.status === 403) {
        request.abort();
        this.detail.set(null);
        this.setSearch('');
        this.page.set('denied');
        return;
      }
      if (response.status === 404) return this.detail.set({ error: 'Aktywność jest niedostępna.' });
      if (response.status !== 200) throw new Error();
      const data = await response.json();
      if (request.signal.aborted) return;
      if (data.id !== id) return this.detail.set({ error: 'Aktywność jest niedostępna.' });
      const { subject, kind, status, description } = data;
      if (typeof subject !== 'string' || !subject.trim() || !this.kindKeys.includes(kind) ||
          !this.statusKeys.includes(status) || (description != null && typeof description !== 'string')) throw new Error();
      const dates = [];
      for (const [field, label] of Object.entries({
        dueAt: 'Termin', startsAt: 'Początek', endsAt: 'Koniec', completedAt: 'Ukończono',
      })) {
        const value = data[field];
        if (value == null) continue;
        if (typeof value !== 'string' || !Number.isFinite(Date.parse(value))) throw new Error();
        dates.push({ label, value });
      }
      const { version, dueAt } = data;
      const record = { id, version, dueAt, subject, kind, status, description, dates };
      this.detail.set({ record });
      if (!Number.isSafeInteger(version) || version < 1 || description === undefined || dueAt === undefined ||
          (dueAt !== null && !/(Z|[+-]\d{2}:\d{2})$/.test(dueAt))) return;
      const editable = await this.session.canEditActivity(status, request.signal).catch(() => false);
      if (!request.signal.aborted && editable) this.detail.set({ record, editable: true });
    } catch {
      if (!request.signal.aborted) this.detail.set({ error: 'Nie udało się pobrać szczegółów aktywności.' });
    }
  }

  protected availableAction(row: ActivityRow) {
    const action = taskAction(row);
    return action && this.allowed().includes(action) ? action : null;
  }

  protected async changeTask(row: ActivityRow, action: TaskAction) {
    const page = this.page();
    const request = this.request;
    if (!page || typeof page === 'string' || !page.items.includes(row) || !request || request.signal.aborted ||
        this.scope().type !== 'global' || this.availableAction(row) !== action || this.creating() || this.pending() ||
        this.session.identityRevision() !== this.revision || this.session.state() !== 'authenticated') return;
    this.pending.set(action);
    this.success.set(null);
    const status = await this.session.changeTask(row, action, request.signal).catch(() => undefined);
    if (request.signal.aborted || this.session.identityRevision() !== this.revision) return;
    this.pending.set(null);
    if (status === 200) {
      void this.load(this.current, action);
      return;
    }
    this.allowed.set([]);
    const operation = action === 'complete' ? 'ukończenia' : 'ponownego otwarcia';
    this.warning.set(status === 409 ? 'Konflikt wersji lub stanu zadania.' :
      status === 403 ? 'Brak uprawnień do ' + operation + ' zadania.' :
      status === 404 ? 'Nie znaleziono zadania lub operacja jest niedostępna.' :
      'Nie udało się potwierdzić ' + operation + ' zadania.');
    this.page.set('review');
  }

  async load(page = this.current, success: TaskAction | null = null) {
    if (this.pending() || this.editingSave()) return;
    this.detail.set(null);
    this.success.set(success);
    this.allowed.set([]);
    this.request?.abort();
    this.current = page;
    this.page.set(null);
    if (this.invalidDay()) return;
    const request = this.request = new AbortController();
    try {
      const scope = this.scope();
      const { kind, status } = this.filters();
      let result: ActivityListPage | 'denied' | 'unavailable' | null;
      switch (scope.type) {
        case 'global':
          result = await this.session.allActivities(page, this.filters(), request.signal);
          break;
        case 'customer':
          result = await this.session.activities(scope.id, page, kind, status, request.signal);
          break;
        case 'contact':
          result = await this.session.contactActivities(scope.id, page, kind, status, request.signal);
          break;
        default:
          throw new Error('Invalid activity scope');
      }
      if (request.signal.aborted) return;
      if (result === 'denied') this.setSearch('');
      this.page.set(result);
      if (scope.type === 'global' && result && typeof result !== 'string' && result.items.some(taskAction)) {
        const allowed = await this.session.grantedTaskActions(request.signal).catch(() => []);
        if (!request.signal.aborted && this.session.identityRevision() === this.revision) this.allowed.set(allowed);
      }
    } catch {
      if (!request.signal.aborted) this.page.set('error');
    }
  }
}
