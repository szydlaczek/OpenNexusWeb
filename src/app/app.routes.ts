import { Routes } from '@angular/router';
import { Activities } from './activities';
import { Contacts } from './contacts';
import { Customers } from './customers';
import { Home } from './home';
import { NameSearch } from './name-search';
import { Opportunities } from './opportunities';
import { Pipelines } from './pipelines';

export const routes: Routes = [
  { path: '', component: Home, title: 'Strona główna | OpenNexus' },
  { path: 'customers', component: Customers, title: 'Klienci | OpenNexus' },
  { path: 'contacts', component: Contacts, title: 'Kontakty | OpenNexus' },
  { path: 'activities', component: Activities, title: 'Aktywności | OpenNexus' },
  { path: 'opportunities', component: Opportunities, title: 'Szanse sprzedaży | OpenNexus' },
  { path: 'pipelines', component: Pipelines, title: 'Lejki sprzedaży | OpenNexus' },
  { path: 'search', component: NameSearch, title: 'Wyszukiwanie | OpenNexus' },
  { path: '**', redirectTo: '' },
];
