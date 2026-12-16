import { ActivityForm } from './activity-form';
import { Component, input, output } from '@angular/core';
import { AvButton } from 'avero-ui/button';
import { ActivityList } from './activity-list';

@Component({
  selector: 'app-customer-activities',
  imports: [AvButton, ActivityList, ActivityForm],
  styleUrl: './customers.scss',
  styles: ':host { width: 100%; }',
  template: `
    <section>
      <button avButton variant="secondary" [disabled]="editor.saving()" (click)="closed.emit()">Wróć do klientów</button>
      <h2>Aktywności — {{ customer().name }}</h2>
      <app-activity-form #editor [scope]="{ type: 'customer', id: customer().id }" [filters]="list.filters()" (created)="list.load(1)" />
      <app-activity-list #list [scope]="{ type: 'customer', id: customer().id }" />
    </section>
  `,
})
export class CustomerActivities {
  readonly customer = input.required<{ id: string; name: string }>();
  readonly closed = output<void>();
}
