import { Injectable, InjectionToken, inject, signal } from '@angular/core';
import Keycloak from 'keycloak-js';
import { createIdentity, origin } from './identity';

export const IDENTITY = new InjectionToken<Keycloak | null | Promise<Keycloak | null>>('Keycloak', {
  factory: createIdentity,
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

export function validRecordId(id: string) {
  return typeof id === 'string' && id !== '00000000-0000-0000-0000-000000000000' &&
      /^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/i.test(id);
}

function validateRecordId(id: string) {
  if (!validRecordId(id)) throw new Error('Invalid record ID');
}

function customerPath(id: string) {
  validateRecordId(id);
  return customersPath + '/' + id;
}

export interface CustomerQuery {
  page: number;
  search: string;
  status: CustomerStatus | '';
}
interface Page<T> {
  items: T[];
  page: number;
  pageSize: number;
  totalCount: number;
}

export type PipelineStage = { id: string; name: string; isActive: boolean };
export type PipelineRow = { id: string; name: string; isActive: boolean; stages: PipelineStage[] };
export type PipelinePage = Page<PipelineRow>;

export type OpportunityRow = { id: string; title: string; status: 'Open' | 'Won' | 'Lost' };
export type OpportunityPage = Page<OpportunityRow>;
export type OpportunityStatus = OpportunityRow['status'];
export type OpportunityDetail = OpportunityRow & {
  version: number;
  actions: OpportunityStatus[];
  lostReason: string | null;
  description: string | null;
  expectedCloseOn: string | null;
};

// DomainRules.Text checks UTF-16 length before trimming .NET whitespace.
export function lossReason(raw: string) {
  return raw.length > 1000 ? '' : raw.replace(/^\p{White_Space}+|\p{White_Space}+$/gu, '');
}

function opportunityRow({ id, title, status }: OpportunityRow): OpportunityRow {
  if (typeof title !== 'string' || !title.trim() || !['Open', 'Won', 'Lost'].includes(status)) {
    throw new Error('Invalid opportunity');
  }
  return { id, title, status };
}

export type ActivityKind = 'Note' | 'Task' | 'Call' | 'Meeting';
export type ActivityStatus = 'Planned' | 'InProgress' | 'Completed' | 'Cancelled';
export interface ActivityFilters {
  kind: string;
  status: string;
  dueDay: string;
  search: string;
}

export function validUtcDay(day: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(day) || day.startsWith('0000')) return false;
  const date = new Date(day + 'T00:00:00Z');
  return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === day;
}

export type ActivityScope = { type: 'global' } | { type: 'customer'; id: string } | { type: 'contact'; id: string };

export interface QuickActivity {
  subject: string;
  kind: 'Note' | 'Task';
  status: 'Planned' | 'InProgress';
  description: string | null;
  dueAt: string | null;
}

export interface ActivityRow {
  version: number;
  id: string;
  subject: string;
  kind: ActivityKind;
  status: ActivityStatus;
  dueAt: string | null;
}

const taskActions = {
  complete: { from: ['Planned', 'InProgress'], to: 'Completed' },
  reopen: { from: ['Completed'], to: 'Planned' },
};
export type TaskAction = keyof typeof taskActions;
const actions: TaskAction[] = ['complete', 'reopen'];

export function taskAction(row: ActivityRow) {
  if (row.kind !== 'Task' || !validRecordId(row.id) || !Number.isSafeInteger(row.version) || row.version < 1) return;
  return actions.find(action => taskActions[action].from.includes(row.status));
}

export type ActivityListPage = Page<ActivityRow>;
export type ActivityPage = Page<ActivityRow & { customerId: string | null; contactId: string | null }>;

export interface ContactInput {
  firstName: string;
  lastName: string;
  email: string | null;
  phone: string | null;
  jobTitle: string | null;
  isActive: boolean;
}

export type ContactPage = Page<ContactInput & { id: string; customerId: string | null }>;

export type CustomerPage = Page<{ id: string; name: string; email: string | null; status: CustomerStatus }>;

@Injectable({ providedIn: 'root' })
export class Session {
  private readonly identity = inject(IDENTITY);
  private client: Keycloak | null = null;
  readonly state = signal<State>('unconfigured');

  // Invalidate in-memory searches even when a new login keeps the authenticated state.
  readonly identityRevision = signal(0);

  async initialize() {
    const callback = location.pathname === '/callback';
    const client = this.client = await this.identity;
    if (!client) {
      if (callback) history.replaceState(null, '', '/customers');
      return;
    }
    client.onAuthRefreshSuccess = () => this.identityRevision.update(value => value + 1);
    client.onTokenExpired = () => this.expire();
    try {
      const signedIn = await client.init({
        flow: 'standard', pkceMethod: 'S256', responseMode: 'fragment',
        checkLoginIframe: false, enableLogging: false, logoutMethod: 'POST',
      });
      this.identityRevision.update(value => value + 1);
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

  contact(id: string, signal: AbortSignal) {
    validateRecordId(id);
    return this.request('/api/contacts/' + id, signal);
  }

  searchNames(term: string, cursor: string | null, signal: AbortSignal) {
    return this.request('/api/search', signal, {
      method: 'POST', body: JSON.stringify({ term, limit: 20, cursor }),
    });
  }

  customerOperations(signal: AbortSignal) {
    return this.request('/api/metadata/entities/customers.customer/operations', signal);
  }

  saveCustomer(input: CustomerInput, edit: { id: string; version: number } | null, signal: AbortSignal) {
    const { name, email, phone, status } = input;
    const body = JSON.stringify({ name, email, phone, status, expectedVersion: edit?.version });
    return this.request(edit ? customerPath(edit.id) + '/basic-details' : customersPath, signal, {
      body, method: edit ? 'PUT' : 'POST',
    });
  }

  contactOperations(signal: AbortSignal) {
    return this.request('/api/metadata/entities/contacts.contact/operations', signal);
  }

  async updateContact(id: string, input: ContactInput, expectedVersion: number, signal: AbortSignal) {
    validateRecordId(id);
    const { firstName, lastName, email, phone, jobTitle, isActive } = input;
    if (!Number.isSafeInteger(expectedVersion) || expectedVersion < 1 || typeof isActive !== 'boolean' ||
        [email, phone, jobTitle].some(value => value !== null && typeof value !== 'string')) {
      throw new Error('Incomplete contact update');
    }
    return this.request('/api/contacts/' + id + '/basic-details', signal, {
      method: 'PUT', body: JSON.stringify({ firstName, lastName, email, phone, jobTitle, isActive, expectedVersion }),
    });
  }

  async createContact(customerId: string, input: ContactInput, signal: AbortSignal) {
    validateRecordId(customerId);
    return this.postContact(input, signal, customerId);
  }

  createStandaloneContact(input: ContactInput, signal: AbortSignal) {
    return this.postContact(input, signal);
  }

  private postContact(input: ContactInput, signal: AbortSignal, customerId?: string) {
    const { firstName, lastName, email, phone, jobTitle, isActive } = input;
    return this.request('/api/contacts', signal, {
      method: 'POST', body: JSON.stringify({ customerId, firstName, lastName, email, phone, jobTitle, isActive }),
    });
  }

  async createActivity(scope: ActivityScope, input: QuickActivity, signal: AbortSignal) {
    const { subject, kind, status, description, dueAt } = input;
    if (!['Note', 'Task'].includes(kind) || !['Planned', 'InProgress'].includes(status)) {
      throw new Error('Invalid initial activity');
    }
    let customerId, contactId;
    switch (scope.type) {
      case 'customer':
        validateRecordId(scope.id);
        customerId = scope.id;
        break;
      case 'contact':
        validateRecordId(scope.id);
        contactId = scope.id;
        break;
      case 'global':
        break;
      default:
        throw new Error('Invalid activity scope');
    }
    const response = await this.request('/api/activities', signal, {
      method: 'POST', body: JSON.stringify({ customerId, contactId, subject, kind, status, description, dueAt }),
    });
    if (response?.status === 201 && scope.type !== 'customer') {
      const record = await response.json();
      validateRecordId(record.id);
      if (record.customerId !== null || record.contactId !== (contactId ?? null) ||
          record.kind !== kind || record.status !== status) {
        throw new Error('Unexpected activity');
      }
    }
    return response;
  }

  private async request(path: string, signal: AbortSignal, write?: { method: 'POST' | 'PUT'; body: string }) {
    const client = this.client;
    if (this.state() !== 'authenticated') return null;
    if (!client?.token || client.isTokenExpired()) {
      this.expire();
      return null;
    }
    const headers: Record<string, string> = { Authorization: 'Bearer ' + client.token };
    if (write) headers['Content-Type'] = 'application/json';
    const response = await fetch(origin + path, {
      headers, ...write,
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
    return this.list<CustomerPage>(customersPath, params, query.page, signal);
  }

  async pipelines(page: number, signal: AbortSignal) {
    if (!Number.isSafeInteger(page) || page < 1) throw new Error('Invalid page');
    const params = new URLSearchParams({ page: String(page), pageSize: '20' });
    const result = await this.list<PipelinePage>('/api/sales/pipelines', params, page, signal);
    if (!result || result === 'denied') return result;
    const items = result.items.map(({ id, name, isActive, stages }) => {
      if (typeof name !== 'string' || !name.trim() || typeof isActive !== 'boolean' || !Array.isArray(stages)) {
        throw new Error('Invalid pipeline');
      }
      const steps = stages.map(stage => {
        if (typeof stage.name !== 'string' || !stage.name.trim()) throw new Error('Invalid stage');
        return { id: stage.id, name: stage.name, isActive: stage.isActive === true };
      });
      return { id, name, isActive, stages: steps };
    });
    return { items, page, pageSize: result.pageSize, totalCount: result.totalCount };
  }

  async createOpportunity(pipeline: PipelineRow, stage: PipelineStage, title: string, amount: number,
      currency: string, signal: AbortSignal) {
    validateRecordId(pipeline.id);
    validateRecordId(stage.id);
    if (!pipeline.isActive || !stage.isActive || !pipeline.stages.includes(stage)) throw new Error('Invalid stage');
    return this.request('/api/sales/opportunities', signal, {
      method: 'POST', body: JSON.stringify({ title, pipelineId: pipeline.id, stageId: stage.id, amount, currency }),
    });
  }

  async opportunities(page: number, status: OpportunityRow['status'] | '', signal: AbortSignal, pipelineId: string | null) {
    if (!Number.isSafeInteger(page) || page < 1) throw new Error('Invalid page');
    const params = new URLSearchParams({ page: String(page), pageSize: '20' });
    if (status) params.set('status', status);
    if (pipelineId !== null) {
      validateRecordId(pipelineId);
      params.set('pipelineId', pipelineId);
    }
    const result = await this.list<Page<OpportunityRow & { pipelineId: string }>>('/api/sales/opportunities', params, page, signal);
    if (!result || result === 'denied') return result;
    if (pipelineId !== null && result.items.some(item => item.pipelineId !== pipelineId)) {
      throw new Error('Unexpected pipeline');
    }
    return { items: result.items.map(opportunityRow), page, pageSize: result.pageSize, totalCount: result.totalCount };
  }

  async opportunity(id: string, signal: AbortSignal, pipelineId: string | null = null): Promise<OpportunityDetail | 'denied' | 'missing' | null> {
    validateRecordId(id);
    const response = await this.request('/api/sales/opportunities/' + id, signal);
    if (!response) return null;
    if (response.status === 403) return 'denied';
    if (response.status === 404) return 'missing';
    if (response.status !== 200) throw new Error('Opportunity request failed');
    const data = await response.json();
    if (signal.aborted || this.state() !== 'authenticated') return null;
    if (data?.id !== id || (pipelineId !== null && data.pipelineId !== pipelineId)) return 'missing';
    const { description = null, expectedCloseOn = null } = data;
    if ((description !== null && typeof description !== 'string') ||
        (expectedCloseOn !== null && (typeof expectedCloseOn !== 'string' || !validUtcDay(expectedCloseOn)))) {
      throw new Error('Invalid opportunity details');
    }
    const row = opportunityRow(data);
    const lostReason = row.status === 'Lost' && typeof data.lostReason === 'string' ? data.lostReason : null;
    let actions: OpportunityStatus[] = [];
    if (Number.isSafeInteger(data.version) && data.version > 0) {
      const allowed = await this.statusActions(row.status, signal).catch(() => []);
      if (allowed === 'denied') return 'denied';
      actions = allowed;
    }
    return { ...row, description, expectedCloseOn, version: data.version, actions, lostReason };
  }

  private async statusActions(from: OpportunityStatus, signal: AbortSignal): Promise<OpportunityStatus[] | 'denied'> {
    const response = await this.request('/api/metadata/entities/sales.opportunity/operations', signal);
    if (response?.status === 403) return 'denied' as const;
    if (response?.status !== 200) return [];
    const data = await response.json();
    if (data?.entityType !== 'sales.opportunity' || data.scope !== 'entity' || !Array.isArray(data.operations)) return [];
    const matches = data.operations.filter((op: { key?: string }) => op?.key === 'transition');
    const [op] = matches;
    const granted = matches.length === 1 && op.isGranted === true && op.httpMethod === 'POST' &&
      op.route === '/api/sales/opportunities/{id}/status' && op.expectedVersionLocation === 'body.expectedVersion' &&
      Array.isArray(op.requiredPermissions) && op.requiredPermissions.length === 1 &&
      op.requiredPermissions[0] === 'sales.opportunities.update' && Array.isArray(op.allowedRecordStatuses) &&
      op.allowedRecordStatuses.includes(from) && Array.isArray(op.transitions);
    if (!granted) return [];
    const permits = (to: OpportunityStatus) => op.transitions.some(
      (t: { from: string; to: string }) => t?.from === from && t.to === to);
    if (from === 'Open') return (['Won', 'Lost'] as const).filter(permits);
    const conditions = op.conditionalPermissions;
    if (!permits('Open') || !Array.isArray(conditions) || conditions.length !== 1) return [];
    const [condition] = conditions;
    return condition?.condition === 'reopening' && condition.isGranted === true &&
      Array.isArray(condition.requiredPermissions) && condition.requiredPermissions.length === 1 &&
      condition.requiredPermissions[0] === 'sales.pipelines.read' ? ['Open'] : [];
  }

  async transitionOpportunity(item: OpportunityDetail, status: OpportunityStatus, rawReason: string,
      signal: AbortSignal, pipelineId: string | null) {
    validateRecordId(item.id);
    const expectedVersion = item.version;
    const validChange = item.status === 'Open' ? status === 'Won' || status === 'Lost' :
      (item.status === 'Won' || item.status === 'Lost') && status === 'Open';
    if (!validChange || !item.actions.includes(status) || !Number.isSafeInteger(expectedVersion) || expectedVersion < 1) {
      throw new Error('Invalid transition');
    }
    const reason = status === 'Lost' ? lossReason(rawReason) : undefined;
    if (reason === '') return 'invalid';
    const response = await this.request('/api/sales/opportunities/' + item.id + '/status', signal, {
      method: 'POST', body: JSON.stringify({ expectedVersion, status, reason }),
    });
    if (response?.status === 400 && status === 'Open') return 'rejected';
    if (response?.status === 400 && status === 'Lost') return 'invalid';
    if (response?.status === 403) return 'forbidden';
    if (response?.status === 404) return 'missing';
    if (response?.status === 409) return 'conflict';
    if (response?.status !== 200) return 'uncertain';
    const data = await response.json();
    return data?.id === item.id && data.status === status && data.version === expectedVersion + 1 &&
      (pipelineId === null || pipelineId === data.pipelineId) ? 'saved' : 'uncertain';
  }

  async allContacts(page: number, signal: AbortSignal) {
    if (!Number.isSafeInteger(page) || page < 1) throw new Error('Invalid page');
    const params = new URLSearchParams({ page: String(page), pageSize: '20' });
    return this.list<ContactPage>('/api/contacts', params, page, signal);
  }

  async contacts(customerId: string, page: number, signal: AbortSignal) {
    return this.linkedList<ContactPage>('/api/contacts', 'customerId', customerId, page, signal);
  }

  activity(id: string, signal: AbortSignal) {
    validateRecordId(id);
    return this.request('/api/activities/' + id, signal);
  }

  updateActivity(id: string, { subject, description, dueAt, expectedVersion }: {
    subject: string; description: string | null; dueAt: string | null; expectedVersion: number;
  }, signal: AbortSignal) {
    validateRecordId(id);
    if (!Number.isSafeInteger(expectedVersion) || expectedVersion < 1) throw new Error('Invalid version');
    return this.request('/api/activities/' + id + '/basic-details', signal, {
      method: 'PUT', body: JSON.stringify({ subject, description, dueAt, expectedVersion }),
    });
  }

  private async activityOperations(signal: AbortSignal) {
    const response = await this.request('/api/metadata/entities/activities.activity/operations', signal);
    if (response?.status !== 200) return [];
    const data = await response.json();
    if (data?.entityType !== 'activities.activity' || data.scope !== 'entity' || !Array.isArray(data.operations)) return [];
    return data.operations;
  }

  async canEditActivity(status: ActivityStatus, signal: AbortSignal) {
    const operations = await this.activityOperations(signal);
    const matches = operations.filter((op: { key?: string }) => op?.key === 'update-basic-details');
    const [op] = matches;
    return matches.length === 1 && op.isGranted === true && op.httpMethod === 'PUT' &&
      op.route === '/api/activities/{id}/basic-details' && op.expectedVersionLocation === 'body.expectedVersion' &&
      Array.isArray(op.requiredPermissions) && op.requiredPermissions.length === 1 &&
      op.requiredPermissions[0] === 'activities.update' && Array.isArray(op.allowedRecordStatuses) &&
      op.allowedRecordStatuses.includes(status);
  }

  async grantedTaskActions(signal: AbortSignal): Promise<TaskAction[]> {
    const operations = await this.activityOperations(signal);
    return actions.filter(action => {
      const { from, to } = taskActions[action];
      const matches = operations.filter((op: { key?: string }) => op?.key === action);
      if (matches.length !== 1) return false;
      const op = matches[0];
      const only = (values: unknown, key: string) => Array.isArray(values) && values.length === 1 && values[0] === key;
      return op.isGranted === true && op.httpMethod === 'POST' && op.route === '/api/activities/{id}/' + action &&
        op.expectedVersionLocation === 'body.expectedVersion' && only(op.requiredPermissions, 'activities.update') &&
        only(op.constraints, 'task-only') && Array.isArray(op.conditionalPermissions) && !op.conditionalPermissions.length &&
        Array.isArray(op.allowedRecordStatuses) && op.allowedRecordStatuses.length === from.length &&
        Array.isArray(op.transitions) && op.transitions.length === from.length &&
        from.every(status => op.allowedRecordStatuses.includes(status) &&
          op.transitions.some((t: { from: string; to: string }) => t?.from === status && t.to === to));
    });
  }

  async changeTask(row: ActivityRow, action: TaskAction, signal: AbortSignal) {
    if (!action || taskAction(row) !== action) throw new Error('Invalid task transition');
    const response = await this.request('/api/activities/' + row.id + '/' + action, signal, {
      method: 'POST', body: JSON.stringify({ expectedVersion: row.version }),
    });
    if (response?.status !== 200) return response?.status;
    const result = await response.json();
    if (result.id !== row.id || result.kind !== 'Task' || result.status !== taskActions[action].to ||
        !Number.isSafeInteger(result.version) || result.version !== row.version + 1 ||
        (action === 'reopen' ? result.completedAt !== null : !Number.isFinite(Date.parse(result.completedAt)))) {
      throw new Error('Unconfirmed task transition');
    }
    return 200;
  }

  async allActivities(page: number, { kind, status, dueDay, search }: ActivityFilters, signal: AbortSignal) {
    if (!Number.isSafeInteger(page) || page < 1) throw new Error('Invalid page');
    const filters: { kind?: string; status?: string; dueBefore?: string } = {};
    if (kind) filters.kind = kind;
    if (status) filters.status = status;
    // PostgreSQL timestamps retain microseconds. Date.toISOString() would stop at milliseconds.
    if (dueDay !== '') {
      if (!validUtcDay(dueDay)) throw new Error('Invalid UTC day');
      filters.dueBefore = dueDay + 'T23:59:59.999999Z';
    }
    const term = search.trim();
    const response = term
      ? await this.request('/api/activities/search', signal, {
          method: 'POST', body: JSON.stringify({ search: term, page, pageSize: 20, ...filters }),
        })
      : await this.request('/api/activities?' + new URLSearchParams({ page: String(page), pageSize: '20', ...filters }), signal);
    if (term && (response?.status === 404 || response?.status === 405)) return 'unavailable';
    const result = await this.parseList<ActivityPage>(response, page, signal);
    if (!result || result === 'denied') return result;
    const items = result.items.map(({ id, subject, kind, status, dueAt, version }) => ({ id, subject, kind, status, dueAt, version }));
    return { items, page, pageSize: result.pageSize, totalCount: result.totalCount };
  }

  async activities(customerId: string, page: number, kind: string, status: string, signal: AbortSignal) {
    const result = await this.linkedList<ActivityPage>('/api/activities', 'customerId', customerId, page, signal, kind, status);
    if (result && result !== 'denied' && result.items.some(item => item.contactId != null)) {
      throw new Error('Unexpected contact link');
    }
    return result;
  }

  async contactActivities(contactId: string, page: number, kind: string, status: string, signal: AbortSignal) {
    const result = await this.linkedList<ActivityPage>('/api/activities', 'contactId', contactId, page, signal, kind, status);
    if (result && result !== 'denied' && result.items.some(item => item.customerId != null)) {
      throw new Error('Unexpected customer link');
    }
    return result;
  }

  private async linkedList<T extends Page<{ customerId: string | null; contactId?: string | null }>>(path: '/api/contacts' | '/api/activities',
      key: 'customerId' | 'contactId', id: string, page: number, signal: AbortSignal, kind = '', status = '') {
    validateRecordId(id);
    if (!Number.isSafeInteger(page) || page < 1) throw new Error('Invalid page');
    const params = new URLSearchParams({ [key]: id, page: String(page), pageSize: '20' });
    if (kind) params.set('kind', kind);
    if (status) params.set('status', status);
    const result = await this.list<T>(path, params, page, signal);
    if (result && result !== 'denied' &&
        result.items.some(item => item[key]?.toLowerCase() !== id.toLowerCase())) {
      throw new Error('Unexpected record link');
    }
    return result;
  }

  private async list<T extends Page<unknown>>(path: typeof customersPath | '/api/contacts' | '/api/activities' | '/api/sales/opportunities' | '/api/sales/pipelines',
      params: URLSearchParams, number: number, signal: AbortSignal): Promise<T | 'denied' | null> {
    return this.parseList<T>(await this.request(path + '?' + params, signal), number, signal);
  }

  private async parseList<T extends Page<unknown>>(response: Response | null, number: number,
      signal: AbortSignal): Promise<T | 'denied' | null> {
    if (!response) return null;
    if (response.status === 403) return 'denied';
    if (!response.ok) throw new Error('List request failed');
    const page: T = await response.json();
    if (signal.aborted || this.state() !== 'authenticated') return null;
    if (!Array.isArray(page.items) || page.page !== number || page.pageSize !== 20 ||
        !Number.isInteger(page.totalCount) || page.totalCount < 0) {
      throw new Error('Invalid page');
    }
    return page;
  }
}
