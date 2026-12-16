import { Component, inject } from '@angular/core';
import { AvButton } from 'avero-ui/button';
import { ActivityList } from './activity-list';
import { Session } from './session';

@Component({
  selector: 'app-activities',
  imports: [AvButton, ActivityList],
  styleUrl: './customers.scss',
  template: `
    <h1>Aktywności</h1>
    <section>
      @if (session.state() === 'authenticated') {
        <button avButton variant="secondary" (click)="session.logout()">Wyloguj się</button>
        @for (revision of [session.identityRevision()]; track revision) {
          <app-activity-list [customer]="null" />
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
export class Activities {
  protected readonly session = inject(Session);
}
