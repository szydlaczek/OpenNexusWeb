import { Component, DestroyRef, effect, inject, signal } from '@angular/core';
import { AvButton } from 'avero-ui/button';
import { ContactForm } from './contact-form';
import { ContactList, ContactListState } from './contact-list';
import { RecordDetail } from './record-detail';
import { Session } from './session';

@Component({
  selector: 'app-contacts',
  imports: [AvButton, ContactForm, ContactList, RecordDetail],
  styleUrl: './customers.scss',
  template: `
    <h1>Kontakty</h1>
    <section>
      @if (session.state() === 'authenticated') {
        <button avButton variant="secondary" (click)="session.logout()">Wyloguj się</button>
        <!-- Destroy drafts and abort pending writes when the session changes. -->
        @for (revision of [session.identityRevision()]; track revision) {
          <app-contact-form #editor [hidden]="!!selected()" [customerId]="null" (created)="load(1)" />
          @if (selected(); as contact) {
            <app-record-detail kind="Contact" [id]="contact.id" (denied)="deny()" />
            <button avButton variant="secondary" (click)="load()">Wróć do kontaktów</button>
          } @else {
            <app-contact-list [page]="page()" [openingDisabled]="editor.saving()" emptyText="W tej firmie nie ma jeszcze kontaktów."
              (opened)="open($event)" (requested)="load($event)" />
          }
        }
      } @else if (session.state() === 'unconfigured') {
        <p>Brak konfiguracji logowania dla tego adresu.</p>
      } @else {
        @if (session.state() === 'expired') { <p role="alert">Sesja wygasła.</p> }
        <button avButton (click)="session.login()">Zaloguj się</button>
      }
    </section>
  `,
})
export class Contacts {
  protected readonly session = inject(Session);
  protected readonly selected = signal<{ id: string } | null>(null);
  protected readonly page = signal<ContactListState>(null);
  private current = 1;
  private request?: AbortController;

  constructor() {
    effect(() => {
      this.session.identityRevision();
      this.current = 1;
      this.request?.abort();
      this.selected.set(null);
      this.page.set(null);
      if (this.session.state() === 'authenticated') void this.load(1);
    });
    inject(DestroyRef).onDestroy(() => this.request?.abort());
  }

  protected open(id: string) {
    this.page.set(null);
    this.selected.set({ id });
  }

  protected deny() {
    this.selected.set(null);
    this.current = 1;
    this.page.set('denied');
  }

  protected async load(number = this.current) {
    this.request?.abort();
    const request = this.request = new AbortController();
    this.current = number;
    this.selected.set(null);
    this.page.set(null);
    try {
      const result = await this.session.allContacts(number, request.signal);
      if (request.signal.aborted) return;
      if (result === 'denied') return this.deny();
      this.page.set(result);
    } catch {
      if (!request.signal.aborted) this.page.set('error');
    }
  }
}
