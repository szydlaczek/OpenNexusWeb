import { Injectable, InjectionToken, inject, isDevMode, signal } from '@angular/core';
import Keycloak from 'keycloak-js';

const origin = 'http://127.0.0.1:4200';
export const IDENTITY = new InjectionToken<Keycloak | null>('Local Keycloak', {
  factory: () => isDevMode() && location.origin === origin
    ? new Keycloak({ url: 'https://localhost:8443', realm: 'web', clientId: 'web' })
    : null,
});

type State = 'unconfigured' | 'anonymous' | 'authenticated' | 'expired' | 'failed';

export type CustomerStatus = 'Lead' | 'Active' | 'Inactive';
export interface CustomerInput {
  name: string;
  email: string | null;
  phone: string | null;
  status: CustomerStatus;
}

const customersPath = '/api/customers';

function customerPath(id: string) {
  if (!/^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/i.test(id)) throw new Error('Invalid customer ID');
  return customersPath + '/' + id;
}

export interface CustomerQuery {
  page: number;
  search: string;
  status: CustomerStatus | '';
}
export interface CustomerPage {
  items: { id: string; name: string; email: string | null; status: CustomerStatus }[];
  page: number;
  pageSize: number;
  totalCount: number;
}

@Injectable({ providedIn: 'root' })
export class Session {
  private readonly client = inject(IDENTITY);
  readonly state = signal<State>('unconfigured');

  async initialize() {
    const client = this.client;
    if (!client) return;
    const callback = location.pathname === '/callback';
    client.onTokenExpired = () => this.expire();
    try {
      const signedIn = await client.init({
        flow: 'standard', pkceMethod: 'S256', responseMode: 'fragment',
        checkLoginIframe: false, enableLogging: false, logoutMethod: 'POST',
      });
      this.state.set(signedIn ? 'authenticated' : callback ? 'failed' : 'anonymous');
    } catch {
      this.state.set('failed');
    } finally {
      if (callback) history.replaceState(null, '', '/customers');
    }
  }

  async login() {
    try {
      await this.client?.login({ redirectUri: origin + '/callback', prompt: 'login' });
    } catch {
      this.state.set('failed');
    }
  }

  async logout() {
    this.state.set('anonymous');
    try {
      await this.client?.logout({ redirectUri: origin + '/customers' });
    } catch {
      this.state.set('failed');
    } finally {
      await this.client?.clearToken();
    }
  }

  private expire() {
    this.state.set('expired');
    void this.client?.clearToken();
  }

  customer(id: string, signal: AbortSignal) {
    return this.request(customerPath(id), signal);
  }

  async hasNoCustomerSchema(signal: AbortSignal) {
    const response = await this.request('/api/metadata/entities/customers.customer', signal);
    if (response?.status !== 200) return false;
    const metadata = await response.json();
    return metadata?.entityType === 'customers.customer' && metadata.isSchemaConfigured === false;
  }

  saveCustomer(input: CustomerInput, edit: { id: string; version: number } | null, signal: AbortSignal) {
    const { name, email, phone, status } = input;
    const body = JSON.stringify({ name, email, phone, status, expectedVersion: edit?.version });
    return this.request(edit ? customerPath(edit.id) : customersPath, signal, body);
  }

  private async request(path: string, signal: AbortSignal, body?: string) {
    const client = this.client;
    if (this.state() !== 'authenticated') return null;
    if (!client?.token || client.isTokenExpired()) {
      this.expire();
      return null;
    }
    const headers: Record<string, string> = { Authorization: 'Bearer ' + client.token };
    if (body) headers['Content-Type'] = 'application/json';
    const response = await fetch(origin + path, {
      headers, ...(body && { body, method: path === customersPath ? 'POST' : 'PUT' }),
      redirect: 'error', mode: 'same-origin', cache: 'no-store', signal,
    });
    if (signal.aborted || this.state() !== 'authenticated') return null;
    if (response.status === 401) {
      this.expire();
      return null;
    }
    return response;
  }

  async customers(query: CustomerQuery, signal: AbortSignal): Promise<CustomerPage | 'denied' | null> {
    const params = new URLSearchParams({ page: String(query.page), pageSize: '20' });
    if (query.search.trim()) params.set('search', query.search.trim());
    if (query.status) params.set('status', query.status);
    const response = await this.request(customersPath + '?' + params, signal);
    if (!response) return null;
    if (response.status === 403) return 'denied';
    if (!response.ok) throw new Error('Customers request failed');
    const page: CustomerPage = await response.json();
    if (signal.aborted || this.state() !== 'authenticated') return null;
    if (!Array.isArray(page.items) || page.page !== query.page || page.pageSize !== 20 ||
        !Number.isInteger(page.totalCount) || page.totalCount < 0) {
      throw new Error('Invalid customer page');
    }
    return page;
  }
}
