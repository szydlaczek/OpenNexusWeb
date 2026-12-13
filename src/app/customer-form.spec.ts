import { TestBed } from '@angular/core/testing';
import { vi } from 'vitest';
import { Customers } from './customers';
import { IDENTITY, Session } from './session';

describe('Customer editor', () => {
  const request = vi.fn();
  const id = '10000000-0000-0000-0000-000000000001';
  const input = { name: 'Firma', email: 'x@y.test', phone: '123', status: 'Inactive' };
  const detail = { id, ...input, version: 7, customFields: {} };
  const operation = {
    key: 'update-basic-details', httpMethod: 'PUT', route: '/api/customers/{id}/basic-details',
    isGranted: true, expectedVersionLocation: 'body.expectedVersion',
  };
  const capabilities = () => Response.json({ entityType: 'customers.customer', operations: [operation] });
  const url = 'http://127.0.0.1:4200/api/customers/' + id;
  let root: HTMLElement;
  const visible = (text: string) => vi.waitFor(() => expect(root.textContent).toContain(text));
  const click = (text: string) => [...root.querySelectorAll('button')]
    .find(button => button.textContent.trim() === text)!.click();
  const name = () => root.querySelector<HTMLInputElement>('form input')!;
  function type(value: string) {
    name().value = value;
    name().dispatchEvent(new Event('input'));
  }

  beforeEach(async () => {
    request.mockReset().mockResolvedValueOnce(Response.json({
      page: 1, pageSize: 20, totalCount: 1, items: [{ ...detail, version: 1 }],
    }));
    vi.stubGlobal('fetch', request);
    const client = { token: 'test', init: async () => true, isTokenExpired: () => false, clearToken: vi.fn() };
    TestBed.configureTestingModule({ providers: [{ provide: IDENTITY, useValue: client }] });
    await TestBed.inject(Session).initialize();
    const fixture = TestBed.createComponent(Customers);
    root = fixture.nativeElement;
    fixture.detectChanges();
    await visible('Firma');
  });
  afterEach(() => { vi.unstubAllGlobals(); });

  it('shows API errors, preserves input and suppresses duplicate POST', async () => {
    click('Dodaj klienta');
    await visible('Zapisz');
    click('Zapisz');
    await visible('Podaj nazwę');
    type('Firma');
    request.mockResolvedValueOnce(Response.json({ errors: { Email: ['Nieprawidłowy adres'] } }, { status: 400 }));
    click('Zapisz');
    click('Zapisz');
    await visible('E-mail — Nieprawidłowy adres');
    expect(name().value).toBe('Firma');
    expect(request).toHaveBeenCalledTimes(2);
    const [url, init] = request.mock.calls[1];
    expect(url).toBe('http://127.0.0.1:4200/api/customers');
    expect(init.method).toBe('POST');
    expect(JSON.parse(init.body)).toEqual({ name: 'Firma', email: null, phone: null, status: 'Lead' });
  });

  it.each([
    [400, 'Sprawdź dane klienta'], [403, 'Brak uprawnień'], [401, 'Sesja wygasła'],
    [404, 'Szkic pozostał'], [405, 'Szkic pozostał'], [500, 'Nie udało się potwierdzić'],
    [0, 'Nie udało się potwierdzić'],
  ] as const)('handles PUT failure %i without full update or duplicate submission', async (status, text) => {
    request.mockResolvedValueOnce(Response.json({ ...detail, customFields: { note: 'private-value' } }))
      .mockResolvedValueOnce(capabilities());
    if (status) request.mockResolvedValueOnce(new Response(null, { status }));
    else request.mockRejectedValueOnce(new TypeError('offline'));
    click('Edytuj');
    await visible('Zapisz');
    expect(root.innerHTML).not.toContain('private-value');
    type('Szkic');
    click('Zapisz');
    click('Zapisz');
    await visible(text);
    if (status === 401) expect(root.querySelector('form')).toBeNull();
    else expect(name().value).toBe('Szkic');
    expect(request.mock.calls.map(([path]) => path).slice(1)).toEqual([
      url, 'http://127.0.0.1:4200/api/metadata/entities/customers.customer/operations', url + '/basic-details',
    ]);
    const init = request.mock.calls[3][1];
    expect(init.method).toBe('PUT');
    expect(JSON.parse(init.body)).toEqual({ ...input, name: 'Szkic', expectedVersion: 7 });
  });

  it.each([
    [{ ...operation, key: 'update' }, 'Bezpieczna edycja'],
    [{ ...operation, route: '/api/customers/{id}' }, 'Bezpieczna edycja'],
    [{ ...operation, isGranted: false }, 'Brak uprawnień'],
    [null, 'Bezpieczna edycja'],
  ] as const)('requires a granted basic edit operation (%j)', async (item, text) => {
    request.mockResolvedValueOnce(Response.json(detail)).mockResolvedValueOnce(Response.json({
      entityType: 'customers.customer', operations: [item],
    }));
    click('Edytuj');
    await visible(text);
    expect(root.textContent).not.toContain('Zapisz');
    expect(request).toHaveBeenCalledTimes(3);
  });

  it('keeps the draft until explicit successful reload, then waits for a new submit', async () => {
    request.mockResolvedValueOnce(Response.json(detail)).mockResolvedValueOnce(capabilities())
      .mockResolvedValueOnce(new Response(null, { status: 409 }))
      .mockResolvedValueOnce(new Response(null, { status: 500 }))
      .mockResolvedValueOnce(Response.json({ ...detail, version: 9, name: 'Nowa' }))
      .mockResolvedValueOnce(capabilities())
      .mockResolvedValueOnce(Response.json(detail));
    click('Edytuj');
    await visible('Zapisz');
    type('Szkic');
    click('Zapisz');
    await visible('Wczytaj aktualną wersję');
    expect(request.mock.calls[1][0]).toBe('http://127.0.0.1:4200/api/customers/' + id);
    expect(JSON.parse(request.mock.calls[3][1].body)).toEqual({ ...input, name: 'Szkic', expectedVersion: 7 });
    expect(root.textContent).not.toContain('Zapisz');
    expect(name().value).toBe('Szkic');
    click('Wczytaj aktualną wersję');
    await visible('Nie udało się pobrać');
    expect(name().value).toBe('Szkic');
    click('Wczytaj aktualną wersję');
    await visible('Zapisz');
    expect(name().value).toBe('Nowa');
    expect(request.mock.calls.map(([, init]) => init.method ?? 'GET')).toEqual(['GET', 'GET', 'GET', 'PUT', 'GET', 'GET', 'GET']);
    click('Zapisz');
    await visible('Zapisano');
    expect(JSON.parse(request.mock.calls[7][1].body).expectedVersion).toBe(9);
  });
});
