import { Component, inject } from '@angular/core';
import { AvButton } from 'avero-ui/button';
import { ActivityForm } from './activity-form';
import { ActivityList } from './activity-list';
import { Session } from './session';

@Component({
  selector: 'app-activities',
  imports: [AvButton, ActivityForm, ActivityList],
  styleUrl: './customers.scss',
  template: `
    <h1>Aktywności</h1>
    <section>
      @if (session.state() === 'authenticated') {
        <button avButton variant="secondary" (click)="session.logout()">Wyloguj się</button>
        @for (revision of [session.identityRevision()]; track revision) {
          <app-activity-form #editor [hidden]="!!list.detail()" [attr.inert]="list.pending() ? '' : null"
            [scope]="{ type: 'global' }" [filters]="list.filters()" (created)="list.load(1)" />
          <app-activity-list #list [creating]="editor.saving()" [scope]="{ type: 'global' }" />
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
