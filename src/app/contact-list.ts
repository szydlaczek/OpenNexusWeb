import { Component, input, output } from '@angular/core';
import { AvButton } from 'avero-ui/button';
import { AvMessage } from 'avero-ui/message';
import { ContactPage } from './session';

export type ContactListState = ContactPage | 'denied' | 'error' | null;

@Component({
  selector: 'app-contact-list',
  imports: [AvButton, AvMessage],
  styleUrl: './customers.scss',
  styles: ':host { width: 100%; }',
  template: `
    <section>
      @let result = page();
      @if (result === null) {
        <p role="status">Pobieranie kontaktów…</p>
      } @else if (result === 'denied') {
        <av-message severity="warn" text="Brak uprawnień do odczytu kontaktów." />
      } @else if (result === 'error') {
        <av-message severity="error" text="Nie udało się pobrać kontaktów." />
        <button avButton (click)="requested.emit(undefined)">Spróbuj ponownie</button>
      } @else {
        @if (!result.totalCount) {
          <p role="status">{{ emptyText() }}</p>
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
                <button avButton variant="secondary" [disabled]="openingDisabled()" (click)="opened.emit(contact.id)"
                  [attr.aria-label]="'Otwórz kontakt ' + contact.firstName + ' ' + contact.lastName">Otwórz</button>
              </li>
            }
          </ul>
          @if (pages(result) > 1 || result.page > 1) {
            <nav aria-label="Strony kontaktów">
              <button avButton variant="secondary" [disabled]="result.page === 1"
                (click)="requested.emit(result.page - 1)">Poprzednia</button>
              <button avButton [disabled]="result.page >= pages(result)"
                (click)="requested.emit(result.page + 1)">Następna</button>
            </nav>
          }
        }
        <button avButton variant="secondary" (click)="requested.emit(undefined)">Odśwież</button>
      }
    </section>
  `,
})
export class ContactList {
  readonly page = input.required<ContactListState>();
  readonly emptyText = input.required<string>();
  readonly openingDisabled = input(false);
  readonly opened = output<string>();
  readonly requested = output<number | undefined>();

  protected pages(result: ContactPage) {
    return Math.ceil(result.totalCount / result.pageSize);
  }
}
