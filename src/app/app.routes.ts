import { Routes } from '@angular/router';
import { Customers } from './customers';
import { Home } from './home';

export const routes: Routes = [
  { path: '', component: Home, title: 'Strona główna | OpenNexus' },
  { path: 'customers', component: Customers, title: 'Klienci | OpenNexus' },
  { path: '**', redirectTo: '' },
];
