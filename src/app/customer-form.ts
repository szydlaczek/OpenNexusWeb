import { Component, DestroyRef, ElementRef, OnInit, inject, input, output, signal, viewChild } from '@angular/core';
import { FormControl, FormGroup, ReactiveFormsModule } from '@angular/forms';
import { AvButton } from 'avero-ui/button';
import { CustomerStatus, Session } from './session';

const unavailable = 'Bezpieczna edycja jest niedostępna. Sprawdź wersję API i czy klient nadal istnieje.';

const labels = new Map(Object.entries({
  name: 'Nazwa', email: 'E-mail', phone: 'Telefon', status: 'Status', expectedversion: 'Wersja',
}));

async function validation(response: Response) {
  const problem = await response.json().catch(() => null);
  const messages = Object.entries(problem?.errors ?? {}).flatMap(([key, errors]) => {
    const field = labels.get(key.toLowerCase()) ?? key.replace(/^CustomFields/i, 'Pola dodatkowe');
    return Array.isArray(errors) ? errors.map(message => field + ' — ' + message) : [];
  });
  return messages.length ? messages : [problem?.title || 'Nieprawidłowe dane.'];
}

@Component({
  selector: 'app-customer-form',
  imports: [AvButton, ReactiveFormsModule],
  styleUrl: './customers.scss',
  template: `
    <form [formGroup]="form" (ngSubmit)="save()" aria-labelledby="editor-title">
      <h2 id="editor-title" tabindex="-1" #title>{{ id() === null ? 'Nowy klient' : 'Edycja klienta' }}</h2>
      @if (ready()) {
        <fieldset [disabled]="!!busy() || conflict()">
          <label>Nazwa (wymagana)
            <input formControlName="name" required maxlength="200" autocomplete="organization" />
          </label>
          <label>E-mail
            <input formControlName="email" inputmode="email" maxlength="320" autocomplete="email" />
          </label>
          <label>Telefon
            <input formControlName="phone" type="tel" maxlength="50" autocomplete="tel" />
          </label>
          <label>Status
            <select formControlName="status">
              <option value="Lead">Potencjalny</option>
              <option value="Active">Aktywny</option>
              <option value="Inactive">Nieaktywny</option>
            </select>
          </label>
        </fieldset>
      }
      <div role="alert">
        @if (errors().length) {
          <strong>{{ errors()[0] }}</strong>
          @for (message of errors().slice(1); track $index) { <p>{{ message }}</p> }
        }
        @if (conflict()) {
          <p>Dane klienta zmieniły się. Wczytanie aktualnej wersji zastąpi niezapisany szkic.</p>
        }
      </div>
      @if (busy()) { <p role="status">{{ busy() }}</p> }
      <div class="actions">
        @if (conflict()) {
          <button avButton type="button" [disabled]="!!busy()" (click)="load()">Wczytaj aktualną wersję</button>
        } @else if (ready()) {
          <button avButton type="submit" [disabled]="!!busy()">Zapisz</button>
        }
        <button avButton type="button" variant="secondary" [disabled]="!!busy() && ready()" (click)="closed.emit(false)">Anuluj</button>
      </div>
    </form>
  `,
})
export class CustomerForm implements OnInit {
  readonly id = input.required<string | null>();
  readonly closed = output<boolean>();
  private readonly session = inject(Session);
  private readonly controller = new AbortController();
  private readonly title = viewChild.required<ElementRef<HTMLElement>>('title');
  private version = 0;
  protected readonly ready = signal(false);
  protected readonly busy = signal('');
  protected readonly conflict = signal(false);
  protected readonly errors = signal<string[]>([]);
  protected readonly form = new FormGroup({
    name: new FormControl('', { nonNullable: true }),
    email: new FormControl<string | null>(null),
    phone: new FormControl<string | null>(null),
    status: new FormControl<CustomerStatus>('Lead', { nonNullable: true }),
  });

  constructor() {
    inject(DestroyRef).onDestroy(() => this.controller.abort());
  }

  ngOnInit() {
    if (this.id() === null) this.ready.set(true);
    else void this.load();
  }

  ngAfterViewInit() {
    this.title().nativeElement.focus();
  }

  private accessible(response: Response) {
    if (response.status === 403) this.errors.set(['Brak uprawnień do tej operacji.']);
    else if (response.status === 404) this.errors.set(['Nie znaleziono klienta.']);
    else return true;
    return false;
  }

  protected async load() {
    const id = this.id();
    if (id === null || this.busy()) return;
    this.busy.set('Pobieranie danych…');
    this.errors.set([]);
    try {
      const response = await this.session.customer(id, this.controller.signal);
      if (!response || !this.accessible(response)) return;
      if (response.status !== 200) throw new Error();
      const record = await response.json();
      const { name, email, phone, status, version } = record;
      if (record.id !== id || !Number.isSafeInteger(version) || version < 1 ||
          typeof name !== 'string' || !(email === null || typeof email === 'string') ||
          !(phone === null || typeof phone === 'string') || !['Lead', 'Active', 'Inactive'].includes(status) ||
          [name, email, phone].some(value => /[\r\n]/.test(value))) throw new Error();
      const capabilities = await this.session.customerOperations(this.controller.signal);
      if (!capabilities) return;
      const metadata = capabilities.status === 200 ? await capabilities.json() : null;
      const operation = metadata?.entityType === 'customers.customer' && Array.isArray(metadata.operations)
        ? metadata.operations.find((item: { key?: string }) => item?.key === 'update-basic-details')
        : undefined;
      if (capabilities.status === 403 || operation?.isGranted === false) {
        this.errors.set(['Brak uprawnień do tej operacji.']);
        return;
      }
      if (operation?.isGranted !== true || operation.httpMethod !== 'PUT' ||
          operation.route !== '/api/customers/{id}/basic-details' ||
          operation.expectedVersionLocation !== 'body.expectedVersion') {
        this.errors.set([unavailable]);
        return;
      }
      this.form.reset({ name, email, phone, status });
      this.version = version;
      this.conflict.set(false);
      this.ready.set(true);
    } catch {
      this.errors.set(['Nie udało się pobrać pełnych danych klienta.']);
    } finally {
      this.busy.set('');
    }
  }

  protected async save() {
    if (!this.ready() || this.busy() || this.conflict()) return;
    const input = this.form.getRawValue();
    if (!input.name.trim()) {
      this.errors.set(['Podaj nazwę klienta.']);
      return;
    }
    this.errors.set([]);
    this.busy.set('Zapisywanie…');
    try {
      const id = this.id();
      const edit = id === null ? null : { id, version: this.version };
      const response = await this.session.saveCustomer(input, edit, this.controller.signal);
      if (!response) return;
      if (edit && (response.status === 404 || response.status === 405)) {
        this.errors.set([unavailable, 'Szkic pozostał w formularzu.']);
        return;
      }
      if (!this.accessible(response)) return;
      if (response.status === 400) {
        this.errors.set(['Sprawdź dane klienta.', ...await validation(response)]);
      } else if (response.status === 409 && edit) {
        this.conflict.set(true);
      } else if (response.status === (edit ? 200 : 201)) {
        await response.json();
        if (this.controller.signal.aborted) return;
        this.closed.emit(true);
        return;
      } else throw new Error();
    } catch {
      this.errors.set(['Nie udało się potwierdzić zapisu. Przed kolejną próbą sprawdź listę klientów.']);
    } finally {
      this.busy.set('');
    }
  }
}
