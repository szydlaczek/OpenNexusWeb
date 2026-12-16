import { TestBed } from '@angular/core/testing';
import { vi } from 'vitest';
import { Contacts } from './contacts';
import { IDENTITY, Session } from './session';

describe('Contacts directory', () => {
  const request = vi.fn();
  const client = {
    token: 'test', init: async () => true, isTokenExpired: () => false, clearToken: vi.fn(),
    tokenParsed: { sub: 'reader', tenant_id: 'first' }, onAuthRefreshSuccess: () => {},
  };
  const contact = { id: '10000000-0000-0000-0000-000000000001', firstName: 'Iga', lastName: 'Test', customerId: null };
  const list = (page = 1) => Response.json({ page, pageSize: 20, items: [contact], totalCount: 21 });
  const empty = () => Response.json({ page: 1, pageSize: 20, items: [], totalCount: 0 });
  let root: HTMLElement;
  const visible = (text: string) => vi.waitFor(() => expect(root.textContent).toContain(text));
  const click = (text: string) => [...root.querySelectorAll('button')]
    .find(item => item.textContent.trim() === text)!.click();

  beforeEach(async () => {
    client.tokenParsed.tenant_id = 'first';
    vi.stubGlobal('fetch', request.mockReset());
    TestBed.configureTestingModule({ providers: [{ provide: IDENTITY, useValue: client }] });
    await TestBed.inject(Session).initialize();
  });
  afterEach(() => { vi.unstubAllGlobals(); });

  function start() {
    const fixture = TestBed.createComponent(Contacts);
    root = fixture.nativeElement;
    fixture.detectChanges();
  }

  async function draft() {
    request.mockResolvedValueOnce(list());
    start();
    await visible('Strona 1');
    click('Dodaj kontakt');
    await visible('bez przypisania do klienta');
    const [first, last] = root.querySelectorAll<HTMLInputElement>('form input');
    first.value = ' Ada ';
    last.value = 'Nowa';
    for (const input of [first, last]) input.dispatchEvent(new Event('input'));
    return first;
  }

  it('allows only basic fields even when the input contains a forged link or tenant', async () => {
    const input = {
      firstName: 'Ada', lastName: 'Nowa', email: null, phone: null, jobTitle: null, isActive: true,
    };
    const extra = { ...input, customerId: contact.id, tenantId: contact.id, customFields: {}, id: contact.id };
    request.mockResolvedValueOnce(new Response(null, { status: 201 }));
    await TestBed.inject(Session).createStandaloneContact(extra, new AbortController().signal);
    const [url, init] = request.mock.calls[0];
    expect(url).toBe('http://127.0.0.1:4200/api/contacts');
    expect(init.method).toBe('POST');
    expect(JSON.parse(init.body)).toEqual(input);
  });

  it('preserves a rejected draft and never retries an uncertain write', async () => {
    const first = await draft();
    request.mockResolvedValueOnce(Response.json({ errors: { CustomFields: ['required'] } }, { status: 400 }))
      .mockResolvedValueOnce(new Response(null, { status: 403 }))
      .mockRejectedValueOnce(new Error('offline'));
    for (const message of ['Firma wymaga pól', 'Brak uprawnień do dodania', 'Nie udało się potwierdzić']) {
      click('Zapisz kontakt');
      await visible(message);
      expect(root.querySelector('input')?.value).toBe(first.value);
    }
    expect(first.value).toBe(' Ada ');
    expect(request).toHaveBeenCalledTimes(4);
  });

  it('discards the draft on a POST 401', async () => {
    await draft();
    request.mockResolvedValueOnce(new Response(null, { status: 401 }));
    click('Zapisz kontakt');
    await visible('Sesja wygasła');
    expect(root.querySelector('form')).toBeNull();
  });

  it('aborts a pending write and ignores its late 201 after identity change', async () => {
    await draft();
    let finish!: (response: Response) => void;
    request.mockReturnValueOnce(new Promise<Response>(done => { finish = done; })).mockResolvedValueOnce(empty());
    click('Zapisz kontakt');
    await visible('Zapisywanie');
    client.tokenParsed.tenant_id = 'second';
    client.onAuthRefreshSuccess();
    await visible('W tej firmie nie ma jeszcze kontaktów');
    expect(request.mock.calls[1][1].signal.aborted).toBe(true);
    expect(root.querySelector('form')).toBeNull();
    finish(new Response(null, { status: 201 }));
    await new Promise(done => setTimeout(done, 0));
    click('Dodaj kontakt');
    await visible('Zapisz kontakt');
    expect(root.querySelector('input')?.value).toBe('');
    expect(request).toHaveBeenCalledTimes(3);
  });

  const linkedId = '20000000-0000-4000-8000-000000000002';
  const fresh = { ...contact, version: 7, email: 'iga@example.test', phone: '123', jobTitle: 'Manager',
    isActive: true, customFields: { region: 'east' } };
  const capabilities = (isGranted = true) => Response.json({ entityType: 'contacts.contact', operations: [{
    key: 'update-basic-details', httpMethod: 'PUT', route: '/api/contacts/{id}/basic-details',
    expectedVersionLocation: 'body.expectedVersion', isGranted,
  }] });

  async function openDetail(row: object = contact, detail: object = contact) {
    request.mockResolvedValueOnce(Response.json({ page: 1, pageSize: 20, items: [row], totalCount: 1 }))
      .mockResolvedValueOnce(Response.json(detail));
    start();
    await visible('Iga Test');
    click('Otwórz');
    await visible('Kontakt — Iga Test');
  }

  it.each([undefined, linkedId])('keeps customerId %s in the detail read-only', async customerId => {
    await openDetail(contact, { ...contact, customerId });
    expect(root.textContent).not.toContain('Edytuj');
    expect(request).toHaveBeenCalledTimes(2);
  });

  it('does not infer standalone status from an incomplete list row', async () => {
    await openDetail({ ...contact, customerId: undefined });
    expect(root.textContent).not.toContain('Edytuj');
  });

  it('requires the granted basic edit operation before fetching a draft', async () => {
    await openDetail();
    request.mockResolvedValueOnce(capabilities(false));
    click('Edytuj kontakt');
    await visible('Brak uprawnień do edycji');
    expect(request).toHaveBeenCalledTimes(3);
  });

  async function begin(overrides = {}) {
    await openDetail();
    request.mockResolvedValueOnce(capabilities()).mockResolvedValueOnce(Response.json({ ...fresh, ...overrides }));
    click('Edytuj kontakt');
  }

  it.each([{ customerId: undefined }, { customerId: linkedId }, { id: linkedId }, { version: undefined }])(
    'rejects an incomplete or changed fresh GET %j', async overrides => {
      await begin(overrides);
      await visible('Nie udało się pobrać pełnych danych');
      expect(root.querySelector('form')).toBeNull();
      expect(request).toHaveBeenCalledTimes(4);
    });

  async function editDraft() {
    await begin();
    await visible('Zapisz kontakt');
    const first = root.querySelector('input')!;
    first.value = 'Ada';
    first.dispatchEvent(new Event('input'));
  }

  it.each([400, 403, 409])('retains the draft on %i without falling back or retrying', async status => {
    await editDraft();
    request.mockResolvedValueOnce(new Response(null, { status }));
    click('Zapisz kontakt');
    await visible(status === 400 ? 'Sprawdź dane' : status === 403 ? 'Brak uprawnień' : 'Wczytaj aktualną wersję');
    expect(root.querySelector('input')?.value).toBe('Ada');
    if (status === 409) expect(root.textContent).not.toContain('Zapisz kontakt');
    expect(request).toHaveBeenCalledTimes(5);
    const [url, init] = request.mock.calls[4];
    expect(url).toBe('http://127.0.0.1:4200/api/contacts/' + contact.id + '/basic-details');
    expect(init.method).toBe('PUT');
    expect(JSON.parse(init.body)).toEqual({ firstName: 'Ada', lastName: 'Test', expectedVersion: 7,
      email: fresh.email, phone: fresh.phone, jobTitle: fresh.jobTitle, isActive: true });
  });

  it('drops the edit draft on 401', async () => {
    await editDraft();
    request.mockResolvedValueOnce(new Response(null, { status: 401 }));
    click('Zapisz kontakt');
    await visible('Sesja wygasła');
    expect(root.querySelector('form')).toBeNull();
  });

  it('drops an open edit on identity change', async () => {
    await editDraft();
    request.mockResolvedValueOnce(empty());
    client.tokenParsed.tenant_id = 'second';
    client.onAuthRefreshSuccess();
    await visible('W tej firmie nie ma jeszcze kontaktów');
    expect(root.querySelector('form')).toBeNull();
    expect(request.mock.calls.every(([, init]) => init.method !== 'PUT')).toBe(true);
  });

  it('opens an unlinked contact and re-fetches the same page without customer requests', async () => {
    request.mockResolvedValueOnce(list()).mockResolvedValueOnce(list(2))
      .mockResolvedValueOnce(Response.json(contact)).mockResolvedValueOnce(list(2));
    start();
    await visible('Strona 1');
    click('Następna');
    await visible('Strona 2');
    click('Otwórz');
    await visible('Kontakt — Iga Test');
    await visible('Edytuj kontakt');
    click('Wróć do kontaktów');
    await visible('Strona 2');
    expect(request.mock.calls.map(([url]) => url)).toEqual([
      '?page=1&pageSize=20', '?page=2&pageSize=20', '/' + contact.id, '?page=2&pageSize=20',
    ].map(path => 'http://127.0.0.1:4200/api/contacts' + path));
  });

  it.each([401, 403])('drops results when refresh returns %i', async status => {
    request.mockResolvedValueOnce(list()).mockResolvedValueOnce(new Response(null, { status }));
    start();
    await visible('Iga Test');
    click('Odśwież');
    await visible(status === 403 ? 'Brak uprawnień' : 'Sesja wygasła');
    expect(root.textContent).not.toContain('Iga Test');
    expect(root.textContent).not.toContain('jeszcze kontaktów');
  });

  it('clears selection when access is revoked on detail', async () => {
    request.mockResolvedValueOnce(list()).mockResolvedValueOnce(new Response(null, { status: 403 }));
    start();
    await visible('Iga Test');
    click('Otwórz');
    await visible('Brak uprawnień do odczytu kontaktów');
    expect(root.querySelector('app-record-detail')).toBeNull();
    expect(root.textContent).not.toContain('Iga Test');
  });

  it('aborts page two on tenant change and ignores late results after an empty first page', async () => {
    let finish!: (value: Response) => void;
    request.mockResolvedValueOnce(list()).mockReturnValueOnce(new Promise<Response>(done => { finish = done; }))
      .mockResolvedValueOnce(empty());
    start();
    await visible('Iga Test');
    click('Następna');
    client.tokenParsed.tenant_id = 'second';
    client.onAuthRefreshSuccess();
    await visible('W tej firmie nie ma jeszcze kontaktów');
    expect(request.mock.calls[1][1].signal.aborted).toBe(true);
    expect(request.mock.calls[2][0]).toContain('?page=1&');
    finish(list(2));
    await new Promise(done => setTimeout(done, 0));
    TestBed.tick();
    expect(root.textContent).not.toContain('Iga Test');
  });
});
