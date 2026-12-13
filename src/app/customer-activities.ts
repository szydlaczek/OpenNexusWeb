import { ActivityForm } from './activity-form';
import { Component, DestroyRef, inject, input, output, signal } from '@angular/core';
import { AvButton } from 'avero-ui/button';
import { AvMessage } from 'avero-ui/message';
import { ActivityKind, ActivityPage, ActivityStatus, Session } from './session';

@Component({
  selector: 'app-customer-activities',
  imports: [AvButton, AvMessage, ActivityForm],
  styleUrl: './customers.scss',
  styles: ':host { width: 100%; }',
  template: `
    <section>
      <button avButton variant="secondary" [disabled]="editor.saving()" (click)="closed.emit()">Wróć do klientów</button>
      <h2>Aktywności — {{ customer().name }}</h2>
      <app-activity-form #editor [customerId]="customer().id" (created)="load(1)" />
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
export class CustomerActivities {
  readonly customer = input.required<{ id: string; name: string }>();
  readonly closed = output<void>();
  protected readonly page = signal<ActivityPage | 'denied' | 'error' | null>(null);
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
  private kind = '';
  private status = '';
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
    this.kind = kind;
    this.status = status;
    void this.load(1);
  }

  protected pages(result: ActivityPage) {
    return Math.ceil(result.totalCount / result.pageSize);
  }

  protected async load(page = this.current) {
    this.request?.abort();
    const request = this.request = new AbortController();
    this.current = page;
    this.page.set(null);
    try {
      const result = await this.session.activities(this.customer().id, page, this.kind, this.status, request.signal);
      if (!request.signal.aborted) this.page.set(result);
    } catch {
      if (!request.signal.aborted) this.page.set('error');
    }
  }
}
