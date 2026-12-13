import { Component } from '@angular/core';
import { AvMessage } from 'avero-ui/message';

@Component({
  selector: 'app-customers',
  imports: [AvMessage],
  template: `
    <h1>Klienci</h1>
    <av-message severity="info" text="Dane klientów pojawią się po podłączeniu API." />
  `,
})
export class Customers {}
