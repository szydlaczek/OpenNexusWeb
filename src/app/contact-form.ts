import { Component, DestroyRef, inject, input, output, signal } from '@angular/core';
import { FormBuilder, ReactiveFormsModule } from '@angular/forms';
import { AvButton } from 'avero-ui/button';
import { Session } from './session';

async function validationError(response: Response) {
  const problem = await response.json().catch(() => null);
  const fields = Object.keys(problem?.errors ?? {}).map(key => key.toLowerCase());
  if (fields.some(key => key.startsWith('customfields'))) {
    return 'Firma wymaga pól dodatkowych, których ten formularz nie obsługuje. Skontaktuj się z administratorem.';
  }
  if (fields.includes('customerid')) return 'Sprawdź, czy wybrany klient jest nadal dostępny.';
  if (fields.includes('email')) return 'Podaj poprawny adres e-mail (do 320 znaków).';
  if (fields.includes('phone')) return 'Skróć numer telefonu do 50 znaków.';
  if (fields.includes('jobtitle')) return 'Skróć stanowisko do 100 znaków.';
  return 'Sprawdź dane kontaktu. Imię i nazwisko są wymagane i mogą mieć po 100 znaków.';
}

@Component({
  selector: 'app-contact-form',
  imports: [AvButton, ReactiveFormsModule],
  styleUrl: './customers.scss',
  styles: ':host { width: 100%; } form { margin-top: 1rem; }',
  template: `
    <button avButton [attr.aria-expanded]="open()" [disabled]="saving()" (click)="toggle()">
      {{ open() ? 'Anuluj dodawanie' : 'Dodaj kontakt' }}
    </button>
    @if (open()) {
      <form [formGroup]="form" (ngSubmit)="save()" aria-label="Nowy kontakt">
        <fieldset [disabled]="saving()">
          <label>Imię (wymagane)
            <input formControlName="firstName" required maxlength="100" autocomplete="given-name" />
          </label>
          <label>Nazwisko (wymagane)
            <input formControlName="lastName" required maxlength="100" autocomplete="family-name" />
          </label>
          <label>E-mail
            <input formControlName="email" maxlength="320" inputmode="email" autocomplete="email" />
          </label>
          <label>Telefon
            <input formControlName="phone" maxlength="50" type="tel" autocomplete="tel" />
          </label>
          <label>Stanowisko
            <input formControlName="jobTitle" maxlength="100" autocomplete="organization-title" />
          </label>
          <label>Status kontaktu
            <select formControlName="isActive">
              <option [ngValue]="true">Aktywny</option>
              <option [ngValue]="false">Nieaktywny</option>
            </select>
          </label>
        </fieldset>
        <div role="alert">{{ error() }}</div>
        <div class="actions">
          <button avButton type="submit" [disabled]="saving()">Zapisz kontakt</button>
        </div>
      </form>
    }
    <div role="status">
      @if (saving()) { Zapisywanie… }
      @else if (saved()) { Zapisano kontakt. Może być na innej stronie listy. }
    </div>
  `,
})
export class ContactForm {
  readonly customerId = input.required<string>();
  readonly created = output<void>();
  readonly saving = signal(false);
  protected readonly open = signal(false);
  protected readonly saved = signal(false);
  protected readonly error = signal('');
  protected readonly form = inject(FormBuilder).nonNullable.group({
    firstName: '', lastName: '', email: '', phone: '', jobTitle: '', isActive: true,
  });
  private readonly session = inject(Session);
  private readonly controller = new AbortController();

  constructor() {
    inject(DestroyRef).onDestroy(() => this.controller.abort());
  }

  protected toggle() {
    this.open.update(value => !value);
    this.form.reset();
    this.saved.set(false);
    this.error.set('');
  }

  protected async save() {
    if (!this.open() || this.saving()) return;
    const { firstName, lastName, email, phone, jobTitle, isActive } = this.form.getRawValue();
    if (!firstName.trim() || !lastName.trim() || firstName.length > 100 || lastName.length > 100) {
      this.error.set('Podaj imię i nazwisko (do 100 znaków każde).');
      return;
    }
    this.saving.set(true);
    this.error.set('');
    const { signal } = this.controller;
    try {
      const response = await this.session.createContact(this.customerId(), {
        firstName: firstName.trim(), lastName: lastName.trim(), email: email.trim() || null,
        phone: phone.trim() || null, jobTitle: jobTitle.trim() || null, isActive,
      }, signal);
      if (!response || signal.aborted) return;
      if (response.status === 400) this.error.set(await validationError(response));
      else if (response.status === 403) {
        this.error.set('Brak uprawnień do dodania kontaktu, powiązania klienta lub zapisu wymaganych pól.');
      } else if (response.status === 201) {
        this.toggle();
        this.saved.set(true);
        this.created.emit();
      } else throw new Error();
    } catch {
      this.error.set('Nie udało się potwierdzić zapisu. Przed kolejną próbą sprawdź listę kontaktów.');
    } finally {
      this.saving.set(false);
    }
  }
}
