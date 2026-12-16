import { Routes } from '@angular/router';
import { Contacts } from './contacts';
import { Customers } from './customers';
import { Home } from './home';
import { NameSearch } from './name-search';

export const routes: Routes = [
  { path: '', component: Home, title: 'Strona główna | OpenNexus' },
  { path: 'customers', component: Customers, title: 'Klienci | OpenNexus' },
  { path: 'contacts', component: Contacts, title: 'Kontakty | OpenNexus' },
  { path: 'search', component: NameSearch, title: 'Wyszukiwanie | OpenNexus' },
  { path: '**', redirectTo: '' },
];
