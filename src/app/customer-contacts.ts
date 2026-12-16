import { Component, DestroyRef, effect, inject, input, output, signal, viewChild } from '@angular/core';
import { AvButton } from 'avero-ui/button';
import { ContactList, ContactListState } from './contact-list';
import { ContactForm } from './contact-form';
import { RecordDetail } from './record-detail';
import { Session } from './session';

@Component({
  selector: 'app-customer-contacts',
  imports: [AvButton, ContactList, ContactForm, RecordDetail],
  styleUrl: './customers.scss',
  styles: ':host { width: 100%; }',
  template: `
    <section>
      <button avButton variant="secondary" [disabled]="editor.saving() || edit()?.saving()" (click)="closed.emit()">Wróć do klientów</button>
      <h2>Kontakty — {{ customer().name }}</h2>
      <app-contact-form #editor [hidden]="!!selected()" [customerId]="customer().id" (created)="load(1)" />
      @if (selected(); as contact) {
        <app-record-detail #detail [hidden]="edit()?.open()" kind="Contact" [id]="contact.id" [customerId]="customer().id" />
        @if (updated()) { <p role="status">Zapisano zmiany kontaktu.</p> }
        @if (detail.ready()) {
          <app-contact-form #edit [customerId]="customer().id" [editId]="contact.id"
            (editing)="updated.set(false)" (updated)="updated.set(true); detail.reload()" />
        }
        <button avButton variant="secondary" [disabled]="edit()?.saving()" (click)="load()">Wróć do kontaktów</button>
      } @else {
        <app-contact-list [page]="page()" [openingDisabled]="editor.saving()"
          emptyText="Ten klient nie ma jeszcze kontaktów." (opened)="open($event)" (requested)="load($event)" />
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
  protected readonly page = signal<ContactListState>(null);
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
