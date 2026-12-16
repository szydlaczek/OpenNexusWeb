import { Component, DestroyRef, inject, input, signal } from '@angular/core';
import { AvButton } from 'avero-ui/button';
import { AvMessage } from 'avero-ui/message';
import { ActivityKind, ActivityListPage, ActivityStatus, Session } from './session';

@Component({
  selector: 'app-activity-list',
  imports: [AvButton, AvMessage],
  styleUrl: './customers.scss',
  styles: ':host { width: 100%; }',
  template: `
    <section>
      <div class="filters">
        <label>Rodzaj
          <select #kind (change)="filter(kind.value, status.value)">
            <option value="">Wszystkie</option>
            @for (key of kindKeys; track key) { <option [value]="key">{{ kinds[key] }}</option> }
          </select>
        </label>
        <label>Status
          <select #status (change)="filter(kind.value, status.value)">
            <option value="">Wszystkie</option>
            @for (key of statusKeys; track key) { <option [value]="key">{{ statuses[key] }}</option> }
          </select>
        </label>
      </div>
      @let result = page();
      @if (result === null) {
        <p role="status">Pobieranie aktywności…</p>
      } @else if (result === 'denied') {
        <av-message severity="warn" text="Brak uprawnień do odczytu aktywności." />
      } @else if (result === 'error') {
        <av-message severity="error" text="Nie udało się pobrać aktywności." />
        <button avButton (click)="load()">Spróbuj ponownie</button>
      } @else {
        @if (!result.totalCount) {
          <p role="status">Brak aktywności dla wybranych kryteriów.</p>
        } @else {
          <p role="status">Liczba aktywności: {{ result.totalCount }} · Strona {{ result.page }} z {{ pages(result) }}</p>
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
              </li>
            }
          </ul>
          @if (pages(result) > 1 || result.page > 1) {
            <nav aria-label="Strony aktywności">
              <button avButton variant="secondary" [disabled]="result.page === 1"
                (click)="load(result.page - 1)">Poprzednia</button>
              <button avButton [disabled]="result.page >= pages(result)"
                (click)="load(result.page + 1)">Następna</button>
            </nav>
          }
        }
        <button avButton variant="secondary" (click)="load()">Odśwież</button>
      }
    </section>
  `,
})
export class ActivityList {
  readonly customer = input.required<{ id: string } | null>();
  protected readonly page = signal<ActivityListPage | 'denied' | 'error' | null>(null);
  private readonly session = inject(Session);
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
  readonly filters = signal({ kind: '', status: '' });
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
    this.filters.set({ kind, status });
    void this.load(1);
  }

  protected pages(result: ActivityListPage) {
    return Math.ceil(result.totalCount / result.pageSize);
  }

  async load(page = this.current) {
    this.request?.abort();
    const request = this.request = new AbortController();
    this.current = page;
    this.page.set(null);
    try {
      const customer = this.customer();
      const { kind, status } = this.filters();
      const result = customer === null
        ? await this.session.allActivities(page, kind, status, request.signal)
        : await this.session.activities(customer.id, page, kind, status, request.signal);
      if (!request.signal.aborted) this.page.set(result);
    } catch {
      if (!request.signal.aborted) this.page.set('error');
    }
  }
}
