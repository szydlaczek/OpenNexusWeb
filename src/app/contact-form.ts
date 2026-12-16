import { Component, DestroyRef, inject, input, output, signal } from '@angular/core';
import { FormBuilder, ReactiveFormsModule } from '@angular/forms';
import { AvButton } from 'avero-ui/button';
import { ContactInput, Session } from './session';

const unavailable = 'Bezpieczna edycja kontaktu jest niedostępna. Sprawdź wersję API i dostępność kontaktu.';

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
    <button avButton [attr.aria-expanded]="open()" [disabled]="saving() || loading()" (click)="toggle()">
      {{ editId() ? (open() ? 'Anuluj edycję' : 'Edytuj kontakt') : (open() ? 'Anuluj dodawanie' : 'Dodaj kontakt') }}
    </button>
    @if (open()) {
      <form [formGroup]="form" (ngSubmit)="save()" [attr.aria-label]="editId() ? 'Edycja kontaktu' : 'Nowy kontakt'">
        @if (!editId() && customerId() === null) { <p>Kontakt zostanie zapisany bez przypisania do klienta.</p> }
        <fieldset [disabled]="saving() || conflict()">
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
        <div class="actions">
          @if (conflict()) {
            <p role="alert">Kontakt zmienił się. Wczytanie aktualnej wersji zastąpi niezapisany szkic.</p>
            <button avButton type="button" [disabled]="loading()" (click)="load()">Wczytaj aktualną wersję</button>
          } @else {
            <button avButton type="submit" [disabled]="saving()">Zapisz kontakt</button>
          }
        </div>
      </form>
    }
    @if (error()) { <div role="alert">{{ error() }}</div> }
    <div role="status">
      @if (loading()) { Pobieranie danych kontaktu… }
      @if (saving()) { Zapisywanie… }
      @else if (saved()) { Zapisano kontakt. Może być na innej stronie listy. }
    </div>
  `,
})
export class ContactForm {
  readonly customerId = input.required<string | null>();
  readonly editId = input<string>();
  readonly editing = output<void>();
  readonly updated = output<void>();
  readonly created = output<void>();
  protected readonly loading = signal(false);
  protected readonly conflict = signal(false);
  private original?: Pick<ContactInput, 'email' | 'phone' | 'jobTitle'> & { id: string; customerId: string | null; version: number };
  readonly saving = signal(false);
  readonly open = signal(false);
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
    if (this.editId() && !this.open()) {
      this.editing.emit();
      void this.load();
      return;
    }
    this.original = undefined;
    this.conflict.set(false);
    this.open.update(value => !value);
    this.form.reset();
    this.saved.set(false);
    this.error.set('');
  }

  protected async load() {
    const id = this.editId();
    const customerId = this.customerId();
    if (!id || (customerId !== null && !customerId) || this.loading() || this.saving()) return;
    this.loading.set(true);
    this.error.set('');
    const { signal } = this.controller;
    try {
      const capabilities = await this.session.contactOperations(signal);
      if (!capabilities) return;
      const metadata = capabilities.ok ? await capabilities.json() : null;
      const operation = metadata?.entityType === 'contacts.contact' && Array.isArray(metadata.operations)
        ? metadata.operations.find((item: { key?: string }) => item?.key === 'update-basic-details')
        : undefined;
      if (capabilities.status === 403 || operation?.isGranted === false) {
        return this.error.set('Brak uprawnień do edycji kontaktu.');
      }
      if (operation?.isGranted !== true || operation.httpMethod !== 'PUT' ||
          operation.route !== '/api/contacts/{id}/basic-details' ||
          operation.expectedVersionLocation !== 'body.expectedVersion') return this.error.set(unavailable);
      if (signal.aborted) return;
      const response = await this.session.contact(id, signal);
      if (!response) return;
      if (response.status === 403) return this.error.set('Brak uprawnień do odczytu kontaktu.');
      if (response.status !== 200) throw new Error();
      const data = await response.json();
      if (signal.aborted) return;
      const { firstName, lastName, email, phone, jobTitle, version, isActive } = data;
      if (data.id !== id || data.customerId !== customerId || typeof isActive !== 'boolean' ||
          !Number.isSafeInteger(version) || version < 1 ||
          [firstName, lastName].some(value => typeof value !== 'string' || !value.trim()) ||
          [email, phone, jobTitle].some(value => value !== null && typeof value !== 'string') ||
          [firstName, lastName, email, phone, jobTitle].some(value => /[\r\n]/.test(value))) throw new Error();
      this.original = { id, customerId, email, phone, jobTitle, version };
      this.form.reset({ firstName, lastName, email: email ?? '', phone: phone ?? '', jobTitle: jobTitle ?? '', isActive });
      this.conflict.set(false);
      this.open.set(true);
    } catch {
      this.error.set('Nie udało się pobrać pełnych danych kontaktu.');
    } finally {
      this.loading.set(false);
    }
  }

  protected async save() {
    if (!this.open() || this.saving() || this.loading() || this.conflict()) return;
    const id = this.editId();
    const original = this.original;
    const customerId = this.customerId();
    if (id !== original?.id || (original && original.customerId !== customerId)) return;
    const { firstName, lastName, email, phone, jobTitle, isActive } = this.form.getRawValue();
    if (!firstName.trim() || !lastName.trim() || firstName.length > 100 || lastName.length > 100) {
      this.error.set('Podaj imię i nazwisko (do 100 znaków każde).');
      return;
    }
    if (id && [email, phone, jobTitle].some(value => value.length && !value.trim())) {
      this.error.set('Aby usunąć wartość, pozostaw pole puste bez spacji.');
      return;
    }
    this.saving.set(true);
    this.error.set('');
    const { signal } = this.controller;
    try {
      // Preserve untouched values exactly, including the distinction between null and an empty string.
      const optional = (value: string, before?: string | null) => value === before ? before : value.trim() || null;
      const input = {
        firstName: firstName.trim(), lastName: lastName.trim(), isActive,
        email: optional(email, original?.email), phone: optional(phone, original?.phone),
        jobTitle: optional(jobTitle, original?.jobTitle),
      };
      const response = id && original
        ? await this.session.updateContact(id, input, original.version, signal)
        : customerId === null
          ? await this.session.createStandaloneContact(input, signal)
          : await this.session.createContact(customerId, input, signal);
      if (!response || signal.aborted) return;
      if (response.status === 400) this.error.set(await validationError(response));
      else if (response.status === 403) {
        this.error.set(id ? 'Brak uprawnień do edycji kontaktu.' :
          customerId === null ? 'Brak uprawnień do dodania kontaktu lub zapisu wymaganych pól.' :
          'Brak uprawnień do dodania kontaktu, powiązania klienta lub zapisu wymaganych pól.');
      } else if (id && response.status === 409) {
        this.conflict.set(true);
      } else if (id && [404, 405].includes(response.status)) {
        this.error.set(unavailable);
      } else if (id && response.status === 200) {
        this.toggle();
        this.updated.emit();
      } else if (!id && response.status === 201) {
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
