import { TestBed } from '@angular/core/testing';
import { vi } from 'vitest';
import { Customers } from './customers';
import { IDENTITY, Session } from './session';

describe('Customer editor', () => {
  const request = vi.fn();
  const id = '10000000-0000-0000-0000-000000000001';
  const input = { name: 'Firma', email: 'x@y.test', phone: '123', status: 'Inactive' };
  const detail = { id, ...input, version: 7, customFields: {} };
  const noSchema = () => Response.json({ entityType: 'customers.customer', isSchemaConfigured: false });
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

  it.each([[403, 'Brak uprawnień'], [401, 'Sesja wygasła'], [404, 'Nie znaleziono']] as const)(
    'handles PUT %i', async (status, text) => {
      request.mockResolvedValueOnce(Response.json(detail)).mockResolvedValueOnce(noSchema()).mockResolvedValueOnce(new Response(null, { status }));
      click('Edytuj');
      await visible('Zapisz');
      click('Zapisz');
      await visible(text);
      if (status === 401) expect(root.querySelector('form')).toBeNull();
    });

  it.each([{ note: 'present' }, null, undefined, []])('blocks unsafe custom fields %j', async customFields => {
    request.mockResolvedValueOnce(Response.json({ ...detail, customFields }));
    click('Edytuj');
    await visible('Edycja zablokowana');
    expect(root.textContent).not.toContain('Zapisz');
    expect(request).toHaveBeenCalledTimes(2);
  });

  it.each([true, undefined, null])('blocks redacted or unknown schemas (%j) after detail', async configured => {
    request.mockResolvedValueOnce(Response.json(detail)).mockResolvedValueOnce(Response.json({
      entityType: 'customers.customer', isSchemaConfigured: configured, customFields: [],
    }));
    click('Edytuj');
    await visible('Edycja zablokowana');
    expect(root.textContent).not.toContain('Zapisz');
    expect(request.mock.calls.slice(1).map(([url]) => url)).toEqual([
      'http://127.0.0.1:4200/api/customers/' + id,
      'http://127.0.0.1:4200/api/metadata/entities/customers.customer',
    ]);
  });

  it('keeps the draft until explicit successful reload, then waits for a new submit', async () => {
    request.mockResolvedValueOnce(Response.json(detail)).mockResolvedValueOnce(noSchema())
      .mockResolvedValueOnce(new Response(null, { status: 409 }))
      .mockResolvedValueOnce(new Response(null, { status: 500 }))
      .mockResolvedValueOnce(Response.json({ ...detail, version: 9, name: 'Nowa' }))
      .mockResolvedValueOnce(noSchema())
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
