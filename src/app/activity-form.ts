import { Component, DestroyRef, inject, input, output, signal } from '@angular/core';
import { FormBuilder, ReactiveFormsModule } from '@angular/forms';
import { AvButton } from 'avero-ui/button';
import { ActivityFilters, ActivityScope, QuickActivity, Session } from './session';

// datetime-local has no offset. Reject normalized dates, including skipped DST minutes.
export function utcDeadline(value: string): string | null {
  if (!value) return null;
  const date = new Date(value);
  const local = new Date(date.getTime() - date.getTimezoneOffset() * 60000);
  if (!Number.isFinite(date.getTime()) || local.toISOString().slice(0, 16) !== value ||
      date.getUTCFullYear() < 1 || date.getUTCFullYear() > 9999) {
    throw new Error('Invalid local time');
  }
  return date.toISOString();
}

async function validationError(response: Response) {
  const problem = await response.json().catch(() => null);
  const fields = Object.keys(problem?.errors ?? {}).map(key => key.toLowerCase());
  if (fields.some(key => key.startsWith('customfields'))) {
    return 'Firma wymaga pól dodatkowych, których ten formularz nie obsługuje. Skontaktuj się z administratorem.';
  }
  if (fields.includes('contactid')) return 'Sprawdź, czy wybrany kontakt jest nadal dostępny.';
  if (fields.includes('customerid')) return 'Sprawdź, czy wybrany klient jest nadal dostępny.';
  if (fields.includes('subject')) return 'Podaj temat do 200 znaków.';
  if (fields.includes('description')) return 'Skróć opis do 4000 znaków.';
  return 'Nie udało się zapisać aktywności. Sprawdź dane i termin.';
}

@Component({
  selector: 'app-activity-form',
  imports: [AvButton, ReactiveFormsModule],
  styleUrl: './customers.scss',
  styles: 'form { margin-top: 1rem; } textarea { resize: vertical; }',
  template: `
    <button avButton [attr.aria-expanded]="open()" [disabled]="saving()" (click)="toggle()">
      {{ open() ? 'Anuluj dodawanie' : 'Dodaj aktywność' }}
    </button>
    @if (open()) {
      <form [formGroup]="form" (ngSubmit)="save(deadline)" aria-label="Nowa aktywność">
        @if (scope().type === 'global') { <p>Aktywność zostanie zapisana bez klienta i kontaktu.</p> }
        <fieldset [disabled]="saving()">
          <label>Typ aktywności
            <select formControlName="kind">
              <option value="Note">Notatka</option>
              <option value="Task">Zadanie</option>
            </select>
          </label>
          <label>Stan początkowy
            <select formControlName="status">
              <option value="Planned">Zaplanowana</option>
              <option value="InProgress">W toku</option>
            </select>
          </label>
          <label>Temat (wymagany)
            <input formControlName="subject" maxlength="200" required />
          </label>
          <label>Termin lokalny ({{ zone }})
            <input #deadline type="datetime-local" formControlName="due" aria-describedby="time-help" />
            <small id="time-help">Przy zmianie czasu wybieramy pierwsze wystąpienie godziny.</small>
          </label>
          <label>Opis
            <textarea formControlName="description" rows="3" maxlength="4000"></textarea>
          </label>
        </fieldset>
        <div role="alert">{{ error() }}</div>
        <div class="actions">
          <button avButton type="submit" [disabled]="saving()">Zapisz aktywność</button>
        </div>
      </form>
    }
    <div role="status">
      @if (saving()) { Zapisywanie… }
      @else if (saved(); as activity) {
        Zapisano aktywność.
        @if ((filters().kind && filters().kind !== activity.kind) ||
             (filters().status && filters().status !== activity.status) ||
             (filters().dueDay && (!activity.dueAt || activity.dueAt.slice(0, 10) > filters().dueDay))) {
          Wybrane filtry ukrywają nową aktywność.
        } @else if (filters().search) {
          Fraza wyszukiwania może ukrywać nową aktywność.
        } @else {
          Może być na innej stronie listy.
        }
      }
    </div>
  `,
})
export class ActivityForm {
  readonly scope = input.required<ActivityScope>();
  readonly filters = input.required<ActivityFilters>();
  readonly created = output<void>();
  readonly saving = signal(false);
  protected readonly open = signal(false);
  protected readonly saved = signal<Pick<QuickActivity, 'kind' | 'status' | 'dueAt'> | null>(null);
  protected readonly error = signal('');
  protected readonly zone = Intl.DateTimeFormat().resolvedOptions().timeZone;
  private readonly session = inject(Session);
  private readonly controller = new AbortController();
  private readonly revision = this.session.identityRevision();
  protected readonly form = inject(FormBuilder).nonNullable.group({
    subject: '', description: '', due: '',
    kind: 'Note' as QuickActivity['kind'],
    status: 'Planned' as QuickActivity['status'],
  });

  constructor() {
    inject(DestroyRef).onDestroy(() => this.controller.abort());
  }

  protected toggle() {
    this.open.update(value => !value);
    this.form.reset();
    this.saved.set(null);
    this.error.set('');
  }

  protected async save(deadline: HTMLInputElement) {
    if (this.saving() || !this.open() || this.controller.signal.aborted ||
        this.session.identityRevision() !== this.revision || this.session.state() !== 'authenticated') return;
    const { subject, description, due, kind, status } = this.form.getRawValue();
    if (!subject.trim() || subject.length > 200) return this.error.set('Podaj temat do 200 znaków.');
    if (description.length > 4000) return this.error.set('Skróć opis do 4000 znaków.');
    let dueAt: string | null;
    try {
      if (!deadline.validity.valid) throw new Error();
      dueAt = utcDeadline(due);
    } catch {
      return this.error.set('Podaj poprawną datę i godzinę w lokalnej strefie czasu.');
    }
    this.error.set('');
    this.saving.set(true);
    try {
      const scope = this.scope();
      const input = { subject: subject.trim(), description: description.trim() || null, dueAt, kind, status };
      const response = await this.session.createActivity(scope, input, this.controller.signal);
      if (!response || this.controller.signal.aborted || this.session.identityRevision() !== this.revision) return;
      if (response.status === 400) this.error.set(await validationError(response));
      else if (response.status === 403) {
        const message = {
          global: 'Brak uprawnień do dodania aktywności lub zapisu wymaganych pól.',
          customer: 'Brak uprawnień do dodania aktywności, powiązania klienta lub zapisu wymaganych pól.',
          contact: 'Brak uprawnień do dodania aktywności, powiązania kontaktu lub zapisu wymaganych pól.',
        };
        this.error.set(message[scope.type]);
      } else if (response.status === 201) {
        this.toggle();
        this.saved.set({ kind, status, dueAt });
        this.created.emit();
      } else throw new Error();
    } catch {
      this.error.set('Nie udało się potwierdzić zapisu. Przed kolejną próbą odśwież listę i sprawdź filtry.');
    } finally {
      this.saving.set(false);
    }
  }
}
