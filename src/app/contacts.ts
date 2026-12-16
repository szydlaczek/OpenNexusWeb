import { Component, DestroyRef, effect, inject, signal, viewChild } from '@angular/core';
import { AvButton } from 'avero-ui/button';
import { ActivityForm } from './activity-form';
import { ActivityList } from './activity-list';
import { ContactForm } from './contact-form';
import { ContactList, ContactListState } from './contact-list';
import { RecordDetail } from './record-detail';
import { Session } from './session';

@Component({
  selector: 'app-contacts',
  imports: [ActivityForm, ActivityList, AvButton, ContactForm, ContactList, RecordDetail],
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
            <app-record-detail #detail [hidden]="edit()?.open()" kind="Contact" [id]="contact.id" (denied)="deny()" />
            @if (updated()) { <p role="status">Zapisano zmiany kontaktu.</p> }
            @if (detail.ready() && !edit()?.open()) {
              @if (showActivities()) {
                <button avButton variant="secondary" [disabled]="activity.saving()" (click)="showActivities.set(false)">Wróć do kontaktu</button>
                <h2>Aktywności kontaktu</h2>
                <app-activity-form #activity [scope]="{ type: 'contact', id: contact.id }"
                  [filters]="list.filters()" (created)="list.load(1)" />
                <app-activity-list #list [scope]="{ type: 'contact', id: contact.id }" />
              } @else {
                <button avButton variant="secondary" (click)="showActivities.set(true)">Aktywności kontaktu</button>
              }
            }
            @if (!showActivities() && contact.standalone && detail.standaloneContact()) {
              <app-contact-form #edit [customerId]="null" [editId]="contact.id"
                (editing)="updated.set(false)" (updated)="updated.set(true); detail.reload()" />
            }
            <button avButton variant="secondary" [disabled]="edit()?.saving() || activityForm()?.saving()" (click)="load()">Wróć do kontaktów</button>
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
  protected readonly activityForm = viewChild(ActivityForm);
  protected readonly edit = viewChild<ContactForm>('edit');
  protected readonly showActivities = signal(false);
  protected readonly updated = signal(false);
  protected readonly selected = signal<{ id: string; standalone: boolean } | null>(null);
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
    const page = this.page();
    if (!page || typeof page === 'string') return;
    const row = page.items.find(item => item.id === id);
    if (!row) return;
    this.showActivities.set(false);
    this.updated.set(false);
    this.page.set(null);
    this.selected.set({ id, standalone: row.customerId === null });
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
