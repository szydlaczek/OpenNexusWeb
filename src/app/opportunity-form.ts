import { Component, DestroyRef, inject, input, output, signal } from '@angular/core';
import { FormBuilder, ReactiveFormsModule } from '@angular/forms';
import { AvButton } from 'avero-ui/button';
import { PipelineRow, PipelineStage, Session, validRecordId } from './session';

const active = (stage: PipelineStage) => stage.isActive && validRecordId(stage.id);
export const selectable = (row: PipelineRow) => row.isActive && validRecordId(row.id) && row.stages.some(active);

@Component({
  selector: 'app-opportunity-form',
  imports: [AvButton, ReactiveFormsModule],
  styleUrl: './customers.scss',
  template: `
    <h1>Nowa szansa sprzedaży</h1>
    <form [formGroup]="form" (ngSubmit)="save()" autocomplete="off">
      <p>Lejek: {{ pipeline().name }}</p>
      <fieldset [disabled]="saving() || uncertain()">
        <label>Etap
          <select formControlName="stage" required>
            <option [ngValue]="null">Wybierz etap</option>
            @for (stage of pipeline().stages; track $index) {
              @if (active(stage)) { <option [ngValue]="stage">{{ stage.name }}</option> }
            }
          </select>
        </label>
        <label>Tytuł<input formControlName="title" required maxlength="200" /></label>
        <label>Kwota<input formControlName="amount" required inputmode="decimal" /></label>
        <label>Waluta
          <select formControlName="currency">
            @for (code of currencies; track code) { <option [value]="code">{{ code }}</option> }
          </select>
        </label>
      </fieldset>
      @if (message()) { <p role="alert">{{ message() }}</p> }
      <div class="actions">
        <button avButton type="submit" [disabled]="saving() || uncertain()">{{ saving() ? 'Zapisywanie…' : 'Zapisz szansę' }}</button>
        <button avButton type="button" variant="secondary" [disabled]="saving()" (click)="cancelled.emit()">Wróć do lejków</button>
      </div>
    </form>
  `,
})
export class OpportunityForm {
  readonly pipeline = input.required<PipelineRow>();
  readonly revision = input.required<number>();
  readonly cancelled = output<void>();
  readonly created = output<void>();
  protected readonly active = active;
  protected readonly currencies = ['PLN', 'EUR', 'USD', 'GBP', 'CHF'];
  protected readonly form = inject(FormBuilder).nonNullable.group({
    stage: null as PipelineStage | null, title: '', amount: '', currency: 'PLN',
  });
  protected readonly saving = signal(false);
  protected readonly uncertain = signal(false);
  protected readonly message = signal('');
  private readonly session = inject(Session);
  private readonly request = new AbortController();

  constructor() {
    inject(DestroyRef).onDestroy(() => this.request.abort());
  }

  private current() {
    return !this.request.signal.aborted && this.session.state() === 'authenticated' &&
      this.revision() === this.session.identityRevision();
  }

  protected async save() {
    if (!this.current() || this.saving() || this.uncertain()) return;
    const row = this.pipeline();
    const { stage, title, amount, currency } = this.form.getRawValue();
    if (!selectable(row) || !stage || !row.stages.includes(stage) || !active(stage)) {
      return this.message.set('Wybierz aktywny etap tego lejka.');
    }
    if (!title.trim() || title.length > 200) return this.message.set('Podaj tytuł do 200 znaków.');
    if (!this.currencies.includes(currency)) return this.message.set('Wybierz walutę z listy.');
    // At most 15 significant decimal digits, including cents. Reject extra precision before conversion.
    const value = Number(amount.replace(',', '.'));
    if (!/^\d{1,13}([.,]\d{1,2})?$/.test(amount) || value > 1_000_000_000_000) {
      return this.message.set('Podaj kwotę od 0 do 1 000 000 000 000 z maksymalnie dwoma miejscami po przecinku.');
    }
    this.message.set('');
    this.saving.set(true);
    const response = await this.session.createOpportunity(row, stage, title.trim(), value, currency, this.request.signal)
      .catch(() => null);
    if (!this.current()) return;
    if (response?.status === 201) return this.created.emit();
    this.saving.set(false);
    if (response?.status === 403) return this.message.set('Brak uprawnień do dodania szansy w tym lejku.');
    if (response?.status === 400 || response?.status === 409) {
      return this.message.set('Sprawdź dane i dostępność etapu. Formularz nie obsługuje wymaganych pól dodatkowych.');
    }
    this.uncertain.set(true);
    this.message.set('Nie udało się potwierdzić zapisu. Sprawdź listę szans przed ponownym dodaniem.');
  }
}
