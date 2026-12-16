import { Component, DestroyRef, inject, input, model, output, signal } from '@angular/core';
import { FormBuilder, ReactiveFormsModule } from '@angular/forms';
import { AvButton } from 'avero-ui/button';
import { utcDeadline } from './activity-form';
import { ActivityRow, Session } from './session';

@Component({
  selector: 'app-activity-edit',
  imports: [AvButton, ReactiveFormsModule],
  styleUrl: './customers.scss',
  template: `
    @if (!editing()) {
      <button avButton (click)="begin()">Edytuj aktywność</button>
    } @else {
      <form [formGroup]="form" (ngSubmit)="save(deadline)" aria-label="Edycja aktywności">
        <fieldset [disabled]="saving()">
          <label>Temat (wymagany)
            <input formControlName="subject" required maxlength="200" />
          </label>
          <label>Opis
            <textarea formControlName="description" rows="4" maxlength="4000"></textarea>
          </label>
          <label>Termin lokalny ({{ zone }})
            <input #deadline type="datetime-local" formControlName="due" aria-describedby="edit-time" />
          </label>
        </fieldset>
        <small id="edit-time">Przy zmianie czasu nowy termin przypada na pierwsze wystąpienie godziny.</small>
        @if (error()) { <p role="alert">{{ error() }}</p> }
        @if (saving()) { <p role="status">Zapisywanie…</p> }
        @if (review()) {
          <button avButton type="button" (click)="refresh(false)">Odrzuć szkic i odśwież</button>
        } @else {
          <div class="actions">
            <button avButton type="submit" [disabled]="saving()">Zapisz zmiany</button>
            <button avButton type="button" variant="secondary" [disabled]="saving()" (click)="editing.set(false)">Anuluj</button>
          </div>
        }
      </form>
    }
  `,
})
export class ActivityEdit {
  readonly record = input.required<ActivityRow & { description: string | null }>();
  readonly saving = model(false);
  readonly reload = output<boolean>();
  protected readonly zone = Intl.DateTimeFormat().resolvedOptions().timeZone;
  protected readonly form = inject(FormBuilder).nonNullable.group({ subject: '', description: '', due: '' });
  protected readonly editing = signal(false);
  protected readonly error = signal('');
  protected readonly review = signal(false);
  private readonly session = inject(Session);
  private readonly revision = this.session.identityRevision();
  private readonly controller = new AbortController();
  private originalMinute = '';

  constructor() {
    inject(DestroyRef).onDestroy(() => this.controller.abort());
  }

  protected begin() {
    const { subject, description, dueAt } = this.record();
    const date = dueAt ? new Date(dueAt) : null;
    this.originalMinute = date ? new Date(date.getTime() - date.getTimezoneOffset() * 60000).toISOString().slice(0, 16) : '';
    this.form.reset({ subject, description: description ?? '', due: this.originalMinute });
    this.error.set('');
    this.editing.set(true);
  }

  protected refresh(saved: boolean) {
    this.editing.set(false);
    this.review.set(false);
    this.reload.emit(saved);
  }

  protected async save(deadline: HTMLInputElement) {
    const { signal } = this.controller;
    if (this.saving() || this.review() || signal.aborted || this.session.identityRevision() !== this.revision ||
        this.session.state() !== 'authenticated') return;
    const record = this.record();
    const { subject, description, due } = this.form.getRawValue();
    if (!subject.trim() || this.form.invalid) return this.error.set('Sprawdź temat i długość opisu.');
    let dueAt = record.dueAt;
    try {
      if (!deadline.validity.valid) throw new Error();
      // A minute control cannot round-trip sub-minute precision or the second DST occurrence.
      if (due !== this.originalMinute) dueAt = utcDeadline(due);
    } catch {
      return this.error.set('Podaj poprawny termin lokalny.');
    }
    this.error.set('');
    this.saving.set(true);
    try {
      const response = await this.session.updateActivity(record.id, {
        subject: subject.trim(), dueAt, expectedVersion: record.version,
        description: this.form.controls.description.dirty ? description.trim() || null : record.description,
      }, signal);
      if (!response || signal.aborted) return;
      if (response.status === 400) return this.error.set('Sprawdź temat, opis i termin.');
      if (response.status === 403) return this.error.set('Brak uprawnień do edycji aktywności.');
      if (response.status === 409) {
        this.review.set(true);
        return this.error.set('Konflikt wersji. Przed dalszą edycją odśwież aktywność.');
      }
      if (response.status !== 200) throw new Error();
      const saved = await response.json();
      if (saved.id !== record.id || saved.version !== record.version + 1) throw new Error();
      if (!signal.aborted && this.revision === this.session.identityRevision()) this.refresh(true);
    } catch {
      if (!signal.aborted) {
        this.review.set(true);
        this.error.set('Nie udało się potwierdzić zapisu. Odśwież aktywność.');
      }
    } finally {
      if (!signal.aborted) this.saving.set(false);
    }
  }
}
