import { Component, DestroyRef, effect, inject, input, output, signal, viewChild } from '@angular/core';
import { AvButton } from 'avero-ui/button';
import { AvMessage } from 'avero-ui/message';
import { ContactForm } from './contact-form';
import { RecordDetail } from './record-detail';
import { ContactPage, Session } from './session';

@Component({
  selector: 'app-customer-contacts',
  imports: [AvButton, AvMessage, ContactForm, RecordDetail],
  styleUrl: './customers.scss',
  styles: ':host { width: 100%; }',
  template: `
    <section>
      <button avButton variant="secondary" [disabled]="editor.saving() || edit()?.saving()" (click)="closed.emit()">Wróć do klientów</button>
      <h2>Kontakty — {{ customer().name }}</h2>
      <app-contact-form #editor [hidden]="!!selected()" [customerId]="customer().id" (created)="load(1)" />
      @let result = page();
      @if (selected(); as contact) {
        <app-record-detail #detail [hidden]="edit()?.open()" kind="Contact" [id]="contact.id" [customerId]="customer().id" />
        @if (updated()) { <p role="status">Zapisano zmiany kontaktu.</p> }
        @if (detail.ready()) {
          <app-contact-form #edit [customerId]="customer().id" [editId]="contact.id"
            (editing)="updated.set(false)" (updated)="updated.set(true); detail.reload()" />
        }
        <button avButton variant="secondary" [disabled]="edit()?.saving()" (click)="load()">Wróć do kontaktów</button>
      } @else if (result === null) {
        <p role="status">Pobieranie kontaktów…</p>
      } @else if (result === 'denied') {
        <av-message severity="warn" text="Brak uprawnień do odczytu kontaktów." />
      } @else if (result === 'error') {
        <av-message severity="error" text="Nie udało się pobrać kontaktów." />
        <button avButton (click)="load()">Spróbuj ponownie</button>
      } @else {
        @if (!result.totalCount) {
          <p role="status">Ten klient nie ma jeszcze kontaktów.</p>
        } @else {
          <p role="status">Liczba kontaktów: {{ result.totalCount }} · Strona {{ result.page }} z {{ pages(result) }}</p>
          <ul aria-label="Kontakty">
            @for (contact of result.items; track contact.id) {
              <li>
                <div>
                  <strong>{{ contact.firstName }} {{ contact.lastName }}</strong>
                  @if (contact.jobTitle) { <div>{{ contact.jobTitle }}</div> }
                  @if (contact.email) { <div>{{ contact.email }}</div> }
                  @if (contact.phone) { <div>{{ contact.phone }}</div> }
                </div>
                <span>{{ contact.isActive ? 'Aktywny' : 'Nieaktywny' }}</span>
                <button avButton variant="secondary" [disabled]="editor.saving()" (click)="open(contact.id)"
                  [attr.aria-label]="'Otwórz kontakt ' + contact.firstName + ' ' + contact.lastName">Otwórz</button>
              </li>
            }
          </ul>
          @if (pages(result) > 1 || result.page > 1) {
            <nav aria-label="Strony kontaktów">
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
export class CustomerContacts {
  readonly customer = input.required<{ id: string; name: string }>();
  readonly closed = output<void>();
  protected readonly edit = viewChild<ContactForm>('edit');
  protected readonly updated = signal(false);
  protected readonly selected = signal<{ id: string } | null>(null);
  protected readonly page = signal<ContactPage | 'denied' | 'error' | null>(null);
  private readonly session = inject(Session);
  private request?: AbortController;
  private current = 1;

  constructor() {
    const revision = this.session.identityRevision();
    effect(() => {
      if (this.session.identityRevision() !== revision) this.closed.emit();
    });
    inject(DestroyRef).onDestroy(() => this.request?.abort());
  }

  ngOnInit() {
    void this.load();
  }

  protected pages(result: ContactPage) {
    return Math.ceil(result.totalCount / result.pageSize);
  }

  protected open(id: string) {
    this.updated.set(false);
    this.page.set(null);
    this.selected.set({ id });
  }

  protected async load(page = this.current) {
    this.selected.set(null);
    this.request?.abort();
    const request = this.request = new AbortController();
    this.current = page;
    this.page.set(null);
    try {
      const result = await this.session.contacts(this.customer().id, page, request.signal);
      if (!request.signal.aborted) this.page.set(result);
    } catch {
      if (!request.signal.aborted) this.page.set('error');
    }
  }
}
