import { Component, DestroyRef, inject, signal } from '@angular/core';
import { AvButton } from 'avero-ui/button';
import { AvMessage } from 'avero-ui/message';
import { CustomerActivities } from './customer-activities';
import { CustomerContacts } from './customer-contacts';
import { CustomerForm } from './customer-form';
import { CustomerPage, CustomerQuery, Session } from './session';

@Component({
  selector: 'app-customers',
  imports: [AvButton, AvMessage, CustomerForm, CustomerContacts, CustomerActivities],
  styleUrl: './customers.scss',
  template: `
    <h1>Klienci</h1>
    <section>
      @switch (session.state()) {
        @case ('unconfigured') {
          <av-message severity="info" text="Brak konfiguracji logowania dla tego adresu." />
        }
        @case ('authenticated') {
          <button avButton variant="secondary" (click)="session.logout()">Wyloguj się</button>
          @if (selected(); as customer) {
            @if (customer.section === 'activities') {
              <app-customer-activities [customer]="customer" (closed)="selected.set(null); load()" />
            } @else {
              <app-customer-contacts [customer]="customer" (closed)="selected.set(null); load()" />
            }
          } @else if (editor(); as selection) {
            <app-customer-form [id]="selection.id" (closed)="close($event)" />
          } @else {
            <button avButton (click)="open(null)">Dodaj klienta</button>
            @if (saved()) { <p role="status">Zapisano dane klienta.</p> }
            <div class="filters">
              <label>Nazwa lub e-mail
                <input type="search" maxlength="200" [value]="query.search" #search
                  (input)="filter(search.value, status.value, 300)" />
              </label>
              <label>Status
                <select [value]="query.status" #status (change)="filter(search.value, status.value)">
                  <option value="">Wszystkie</option>
                  <option value="Lead">Potencjalny</option>
                  <option value="Active">Aktywny</option>
                  <option value="Inactive">Nieaktywny</option>
                </select>
              </label>
            </div>
            @let result = page();
            @if (result === 'denied') {
              <av-message severity="warn" text="Brak uprawnień do odczytu klientów w tej firmie." />
            } @else if (result === 'error') {
              <av-message severity="error" text="Nie udało się pobrać klientów." />
            } @else if (result === null) {
              <p role="status">Pobieranie klientów…</p>
            } @else if (!result.totalCount) {
              <p role="status">{{ query.search || query.status
                ? 'Brak wyników. Zmień kryteria wyszukiwania.' : 'W tej firmie nie ma jeszcze klientów.' }}</p>
            } @else {
              <p role="status">Liczba wyników: {{ result.totalCount }} · Strona {{ result.page }} z {{ pages(result) }}</p>
              <ul aria-label="Klienci">
                @for (customer of result.items; track customer.id) {
                  <li>
                    <div><strong>{{ customer.name }}</strong>
                      @if (customer.email) { <div>{{ customer.email }}</div> }
                    </div>
                    <span>{{ labels[customer.status] }}</span>
                    <button avButton variant="secondary" [attr.aria-label]="'Kontakty klienta ' + customer.name"
                      (click)="show(customer, 'contacts')">Kontakty</button>
                    <button avButton variant="secondary" [attr.aria-label]="'Aktywności klienta ' + customer.name"
                      (click)="show(customer, 'activities')">Aktywności</button>
                    <button avButton variant="secondary" [attr.aria-label]="'Edytuj ' + customer.name"
                      (click)="open(customer.id)">Edytuj</button>
                  </li>
                }
              </ul>
              @if (pages(result) > 1) {
                <nav aria-label="Strony klientów">
                  <button avButton variant="secondary" [disabled]="result.page === 1"
                    (click)="load(result.page - 1)">Poprzednia</button>
                  <button avButton [disabled]="result.page >= pages(result)"
                    (click)="load(result.page + 1)">Następna</button>
                </nav>
              }
            }
            @if (result !== null) {
              <button avButton variant="secondary" (click)="load()">
                {{ result === 'error' ? 'Spróbuj ponownie' : 'Odśwież' }}
              </button>
            }
          }
        }
        @default {
          @switch (session.state()) {
            @case ('expired') {
              <av-message severity="warn" text="Sesja wygasła. Zaloguj się ponownie." />
            }
            @case ('failed') {
              <av-message severity="error" text="Nie udało się potwierdzić sesji. Spróbuj ponownie." />
            }
            @default { <p>Zaloguj się, aby zobaczyć klientów swojej firmy.</p> }
          }
          <button avButton (click)="session.login()">Zaloguj się</button>
        }
      }
    </section>
  `,
})
export class Customers {
  protected readonly session = inject(Session);
  protected readonly page = signal<CustomerPage | 'denied' | 'error' | null>(null);
  protected readonly labels = { Lead: 'Potencjalny', Active: 'Aktywny', Inactive: 'Nieaktywny' };
  protected query: CustomerQuery = { page: 1, search: '', status: '' };
  private request?: AbortController;
  private timer?: ReturnType<typeof setTimeout>;

  protected readonly selected = signal<{ id: string; name: string; section: 'contacts' | 'activities' } | null>(null);
  protected readonly editor = signal<{ id: string | null } | null>(null);
  protected readonly saved = signal(false);

  protected show({ id, name }: CustomerPage['items'][number], section: 'contacts' | 'activities') {
    this.saved.set(false);
    this.selected.set({ id, name, section });
  }

  protected open(id: string | null) {
    this.cancel();
    this.saved.set(false);
    this.editor.set({ id });
  }

  protected close(saved: boolean) {
    this.editor.set(null);
    this.saved.set(saved);
    void this.load();
  }

  constructor() {
    inject(DestroyRef).onDestroy(() => this.cancel());
    if (this.session.state() === 'authenticated') void this.load();
  }

  protected pages(result: CustomerPage) {
    return Math.ceil(result.totalCount / result.pageSize);
  }

  private cancel() {
    clearTimeout(this.timer);
    this.request?.abort();
    this.page.set(null);
  }

  protected filter(search: string, status: string, delay = 0) {
    if (status !== '' && status !== 'Lead' && status !== 'Active' && status !== 'Inactive') return;
    this.cancel();
    this.query = { search: search.trim(), status, page: 1 };
    this.timer = setTimeout(() => this.load(), delay);
  }

  protected async load(page = this.query.page) {
    this.cancel();
    this.query = { ...this.query, page };
    const request = this.request = new AbortController();
    try {
      const result = await this.session.customers(this.query, request.signal);
      if (!request.signal.aborted) this.page.set(result);
    } catch {
      if (!request.signal.aborted) this.page.set('error');
    }
  }
}
