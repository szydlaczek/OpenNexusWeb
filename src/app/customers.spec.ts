import { TestBed } from '@angular/core/testing';
import { vi } from 'vitest';
import { utcDeadline } from './activity-form';
import { Customers } from './customers';
import { IDENTITY, Session } from './session';

function pendingResponse() {
  let resolve!: (value: Response) => void;
  let reject!: (reason: Error) => void;
  const promise = new Promise<Response>((ok, fail) => { resolve = ok; reject = fail; });
  return { promise, resolve, reject };
}

describe('Customers list', () => {
  const fetchPage = vi.fn();
  const response = (name: string, page = 1, totalCount = 21) => Response.json({
    page, pageSize: 20, totalCount,
    items: name ? [{ id: '1', name, email: 'a@example.test', status: 'Active' }] : [],
  });
  let root: HTMLElement;
  const visible = (text: string) => vi.waitFor(() => expect(root.textContent).toContain(text));
  const click = (text: string) => [...root.querySelectorAll('button')]
    .find(button => button.textContent.trim() === text)!.click();
  function change(selector: 'input' | 'select', value: string) {
    const control = root.querySelector(selector)!;
    control.value = value;
    control.dispatchEvent(new Event(selector === 'input' ? 'input' : 'change'));
  }
  function render() {
    const fixture = TestBed.createComponent(Customers);
    root = fixture.nativeElement;
    fixture.detectChanges();
  }

  beforeEach(async () => {
    fetchPage.mockReset();
    vi.stubGlobal('fetch', fetchPage);
    const client = { token: 'test', clearToken: vi.fn(), init: async () => true, isTokenExpired: () => false };
    TestBed.configureTestingModule({ providers: [{ provide: IDENTITY, useValue: client }] });
    await TestBed.inject(Session).initialize();
  });
  afterEach(() => { vi.unstubAllGlobals(); });

  it('uses API totals and resets both filters to page one without losing the other filter', async () => {
    fetchPage.mockResolvedValueOnce(response('First')).mockResolvedValueOnce(response('Second', 2))
      .mockResolvedValueOnce(response('Filtered')).mockResolvedValueOnce(response('Last', 2))
      .mockResolvedValueOnce(response('Match', 1, 1));
    render();
    expect(root.textContent).toContain('Pobieranie');
    await visible('Liczba wyników: 21');
    await visible('Aktywny');
    click('Następna');
    await visible('Second');
    change('select', 'Active');
    await visible('Filtered');
    click('Następna');
    await visible('Last');
    change('input', '  Łódź & +  ');
    await visible('Match');
    expect(fetchPage.mock.calls.map(([url]) => new URL(url).search)).toEqual([
      '?page=1&pageSize=20', '?page=2&pageSize=20', '?page=1&pageSize=20&status=Active',
      '?page=2&pageSize=20&status=Active', '?page=1&pageSize=20&search=%C5%81%C3%B3d%C5%BA+%26+%2B&status=Active',
    ]);
    expect(root.textContent).not.toContain('Następna');
  });

  it('distinguishes empty company and no matches and retries the same query', async () => {
    fetchPage.mockResolvedValueOnce(response('', 1, 0)).mockRejectedValueOnce(new Error())
      .mockResolvedValueOnce(response('', 1, 0));
    render();
    await visible('nie ma jeszcze klientów');
    change('select', 'Lead');
    await visible('Spróbuj ponownie');
    click('Spróbuj ponownie');
    await visible('Brak wyników');
    expect(fetchPage.mock.calls[2][0]).toBe(fetchPage.mock.calls[1][0]);
  });

  it('ignores late success, failure and 401 after a newer denial', async () => {
    const slow = pendingResponse();
    const failure = pendingResponse();
    const unauthorized = pendingResponse();
    fetchPage.mockResolvedValueOnce(response('Previous')).mockReturnValueOnce(slow.promise)
      .mockReturnValueOnce(failure.promise).mockReturnValueOnce(unauthorized.promise)
      .mockResolvedValueOnce(new Response(null, { status: 403 }));
    render();
    await visible('Previous');
    click('Odśwież');
    for (const [index, status] of ['Lead', 'Inactive', 'Active'].entries()) {
      change('select', status);
      await vi.waitFor(() => expect(fetchPage).toHaveBeenCalledTimes(index + 3));
    }
    await visible('Brak uprawnień');
    expect(fetchPage.mock.calls[1][1].signal.aborted).toBe(true);
    slow.resolve(response('Late'));
    failure.reject(new Error());
    unauthorized.resolve(new Response(null, { status: 401 }));
    await new Promise(resolve => setTimeout(resolve, 10));
    expect(root.textContent).toContain('Brak uprawnień');
    expect(root.querySelector('li')).toBeNull();
  });

  const id = '10000000-0000-4000-8000-000000000001';
  const customers = () => Response.json({
    items: [{ id, name: 'Demo', status: 'Lead' }], page: 1, pageSize: 20, totalCount: 1,
  });
  const contactId = '20000000-0000-4000-8000-000000000003';
  const contacts = (customerId = id, recordId = contactId) => Response.json({
    items: [{ id: recordId, customerId, firstName: 'Anna', lastName: 'Test', isActive: true,
      jobTitle: 'Kierownik', phone: '123', email: 'test@example.test' }],
    page: 1, pageSize: 20, totalCount: 21,
  });

  async function openContacts() {
    render();
    await visible('Demo');
    click('Kontakty');
  }

  it('rejects missing, empty or malformed customer IDs before issuing any request', async () => {
    const session = TestBed.inject(Session);
    for (const value of ['', ' ', '00000000-0000-0000-0000-000000000000', id + '&page=2',
      undefined, null, [id]]) {
      const signal = new AbortController().signal;
      await expect(session.createActivity({ type: 'customer', id: value as string }, {
        kind: 'Task', status: 'Planned', subject: 'x', description: null, dueAt: null,
      }, signal)).rejects.toThrow();
      await expect(session.createContact(value as string, {
        firstName: 'Jan', lastName: 'Test', email: null, phone: null, jobTitle: null, isActive: true,
      }, signal)).rejects.toThrow();
      await expect(session.contacts(value as string, 1, signal)).rejects.toThrow();
      await expect(session.activities(value as string, 1, '', '', signal)).rejects.toThrow();
    }
    expect(fetchPage).not.toHaveBeenCalled();
  });

  async function contactDraft() {
    fetchPage.mockResolvedValueOnce(customers()).mockResolvedValueOnce(contacts());
    await openContacts();
    await visible('Anna Test');
    click('Dodaj kontakt');
    await visible('Zapisz kontakt');
    const [first, last] = root.querySelectorAll<HTMLInputElement>('form input');
    for (const [control, value] of [[first, ' Jan '], [last, ' Nowy ']] as const) {
      control.value = value;
      control.dispatchEvent(new Event('input'));
    }
  }

  it('never copies the draft to another customer', async () => {
    await contactDraft();
    const other = '20000000-0000-4000-8000-000000000002';
    fetchPage.mockResolvedValueOnce(Response.json({
      items: [{ id: other, name: 'Other', status: 'Lead' }], page: 1, pageSize: 20, totalCount: 1,
    })).mockResolvedValueOnce(contacts(other));
    click('Wróć do klientów');
    await visible('Other');
    click('Kontakty');
    await visible('Dodaj kontakt');
    expect(root.querySelector('form')).toBeNull();
    click('Dodaj kontakt');
    await visible('Zapisz kontakt');
    expect(root.querySelector('input')!.value).toBe('');
    expect(fetchPage.mock.calls.every(([, init]) => init.method !== 'POST')).toBe(true);
  });

  it('keeps create independent of list access and confirms one POST even when refresh is denied', async () => {
    const slow = pendingResponse();
    fetchPage.mockResolvedValueOnce(customers()).mockResolvedValueOnce(new Response(null, { status: 403 }))
      .mockReturnValueOnce(slow.promise).mockResolvedValueOnce(new Response(null, { status: 403 }));
    await openContacts();
    await visible('Brak uprawnień do odczytu');
    click('Dodaj kontakt');
    await visible('Zapisz kontakt');
    click('Zapisz kontakt');
    await visible('Podaj imię i nazwisko');
    change('input', ' Jan ');
    const last = root.querySelector<HTMLInputElement>('[formControlName="lastName"]')!;
    last.value = ' Nowy ';
    last.dispatchEvent(new Event('input'));
    const select = root.querySelector('select')!;
    select.selectedIndex = 1;
    select.dispatchEvent(new Event('change'));
    click('Zapisz kontakt');
    click('Zapisz kontakt');
    await visible('Zapisywanie');
    expect(fetchPage).toHaveBeenCalledTimes(3);
    const [url, init] = fetchPage.mock.calls[2];
    expect(url).toBe('http://127.0.0.1:4200/api/contacts');
    expect(init.method).toBe('POST');
    expect(JSON.parse(init.body)).toEqual({
      customerId: id, firstName: 'Jan', lastName: 'Nowy', email: null, phone: null, jobTitle: null, isActive: false,
    });
    slow.resolve(new Response(null, { status: 201 }));
    await visible('Zapisano kontakt');
    await visible('Brak uprawnień do odczytu');
    expect(root.querySelector('form')).toBeNull();
    expect(fetchPage).toHaveBeenCalledTimes(4);
    expect(fetchPage.mock.calls[3][0]).toBe(fetchPage.mock.calls[1][0]);
  });

  it.each([
    [400, 'CustomFields.code', 'Firma wymaga pól dodatkowych'], [400, 'CustomerId', 'wybrany klient'],
    [403, '', 'Brak uprawnień do dodania'], [500, '', 'potwierdzić'], [0, '', 'potwierdzić'],
  ] as const)('preserves a contact draft without replay on %i %s', async (status, field, text) => {
    await contactDraft();
    if (status) fetchPage.mockResolvedValueOnce(Response.json({ errors: { [field]: ['private'] } }, { status }));
    else fetchPage.mockRejectedValueOnce(new Error('offline'));
    click('Zapisz kontakt');
    await visible(text);
    expect(root.querySelector('input')!.value).toBe(' Jan ');
    expect(root.textContent).not.toContain('private');
    expect(fetchPage).toHaveBeenCalledTimes(3);
  });

  it('discards the contact draft on session expiry', async () => {
    await contactDraft();
    fetchPage.mockResolvedValueOnce(new Response(null, { status: 401 }));
    click('Zapisz kontakt');
    await visible('Sesja wygasła');
    expect(root.querySelector('form')).toBeNull();
    expect(root.textContent).not.toContain('Anna Test');
  });

  it('aborts a pending contact on identity change and ignores late success', async () => {
    await contactDraft();
    const slow = pendingResponse();
    fetchPage.mockReturnValueOnce(slow.promise).mockResolvedValueOnce(response('Other'));
    click('Zapisz kontakt');
    await visible('Zapisywanie');
    TestBed.inject(Session).identityRevision.update(value => value + 1);
    await visible('Other');
    expect(fetchPage.mock.calls[2][1].signal.aborted).toBe(true);
    slow.resolve(new Response(null, { status: 201 }));
    await slow.promise;
    TestBed.tick();
    expect(root.querySelector('form')).toBeNull();
    expect(root.textContent).not.toContain('Zapisano kontakt');
    expect(fetchPage).toHaveBeenCalledTimes(4);
  });

  const detail = { id: contactId, customerId: id, firstName: 'Anna', lastName: 'Nowa',
    phone: '456', email: 'new@example.test' };

  describe('Contact basic edit', () => {
    const values = { firstName: 'Jan', lastName: 'Nowy', isActive: false, email: 'jan@example.test',
      phone: '123', jobTitle: 'Kierownik' };
    const fresh = { ...values, id: contactId, customerId: id, version: 8, customFields: { note: 'private' } };
    const capabilities = () => Response.json({ entityType: 'contacts.contact', operations: [{
      key: 'update-basic-details', httpMethod: 'PUT', route: '/api/contacts/{id}/basic-details',
      expectedVersionLocation: 'body.expectedVersion', isGranted: true,
    }] });
    const input = (field: string) => root.querySelector<HTMLInputElement>('[formControlName="' + field + '"]')!;
    const type = (field: string, value: string) => {
      input(field).value = value;
      input(field).dispatchEvent(new Event('input'));
    };
    async function start(record: object = fresh) {
      fetchPage.mockResolvedValueOnce(customers()).mockResolvedValueOnce(contacts())
        .mockResolvedValueOnce(Response.json(detail)).mockResolvedValueOnce(capabilities())
        .mockResolvedValueOnce(Response.json(record));
      await openContacts();
      await visible('Anna Test');
      click('Otwórz');
      await visible('Edytuj kontakt');
      click('Edytuj kontakt');
    }

    it.each(['email', 'phone', 'jobTitle'])('only clears %s, preserving the other fresh values', async field => {
      await start();
      await visible('Zapisz kontakt');
      expect(input(field).value).toBe(values[field as keyof typeof values]);
      expect(root.textContent).not.toContain('private');
      type(field, '');
      fetchPage.mockResolvedValueOnce(Response.json({ ...fresh, [field]: null, version: 9 }))
        .mockResolvedValueOnce(Response.json({ ...fresh, [field]: null, version: 9 }));
      click('Zapisz kontakt');
      click('Zapisz kontakt');
      await visible('Zapisano zmiany kontaktu');
      await visible('Kontakt — Jan Nowy');
      const [url, init] = fetchPage.mock.calls[5];
      expect(url).toBe('http://127.0.0.1:4200/api/contacts/' + contactId + '/basic-details');
      expect(init.method).toBe('PUT');
      expect(JSON.parse(init.body)).toEqual({ ...values, [field]: null, expectedVersion: 8 });
      expect(fetchPage).toHaveBeenCalledTimes(7);
    });

    it.each([{ phone: undefined }, { email: undefined }, { jobTitle: undefined }, { isActive: null },
      { version: 0 }, { customerId: null }, { id }])('blocks incomplete or unrelated reads %j', async override => {
      await start({ ...fresh, ...override });
      await visible('Nie udało się pobrać pełnych danych');
      expect(root.querySelector('form')).toBeNull();
      expect(fetchPage).toHaveBeenCalledTimes(5);
    });

    it.each([[400, 'Podaj poprawny adres'], [403, 'Brak uprawnień'], [404, 'niedostępna'],
      [405, 'niedostępna'], [500, 'potwierdzić'], [401, 'Sesja wygasła']] as const)(
      'never falls back on %i and clears the draft only on expiry', async (status, text) => {
        await start();
        await visible('Zapisz kontakt');
        type('firstName', 'Szkic');
        fetchPage.mockResolvedValueOnce(Response.json({ errors: { Email: ['invalid'] } }, { status }));
        click('Zapisz kontakt');
        await visible(text);
        if (status === 401) expect(root.querySelector('form')).toBeNull();
        else expect(input('firstName').value).toBe('Szkic');
        expect(fetchPage).toHaveBeenCalledTimes(6);
        expect(fetchPage.mock.calls[5][0]).toMatch(/\/basic-details$/);
      });

    it('locks the draft until explicit successful reload and uses the new version only on submit', async () => {
      await start();
      await visible('Zapisz kontakt');
      type('firstName', 'Szkic');
      fetchPage.mockResolvedValueOnce(new Response(null, { status: 409 }))
        .mockResolvedValueOnce(capabilities()).mockRejectedValueOnce(new Error('offline'))
        .mockResolvedValueOnce(capabilities()).mockResolvedValueOnce(Response.json({ ...fresh, phone: null, version: 9 }))
        .mockResolvedValueOnce(new Response(null, { status: 403 }));
      click('Zapisz kontakt');
      await visible('Wczytaj aktualną wersję');
      root.querySelector('form')!.dispatchEvent(new Event('submit'));
      expect(fetchPage).toHaveBeenCalledTimes(6);
      click('Wczytaj aktualną wersję');
      await visible('Nie udało się pobrać');
      expect(input('firstName').value).toBe('Szkic');
      click('Wczytaj aktualną wersję');
      await visible('Zapisz kontakt');
      expect(input('firstName').value).toBe('Jan');
      expect(fetchPage).toHaveBeenCalledTimes(10);
      click('Zapisz kontakt');
      await visible('Brak uprawnień');
      expect(JSON.parse(fetchPage.mock.calls[10][1].body)).toEqual({ ...values, phone: null, expectedVersion: 9 });
    });

    it('aborts the edit and removes draft data on identity change', async () => {
      await start();
      await visible('Zapisz kontakt');
      const pending = pendingResponse();
      fetchPage.mockReturnValueOnce(pending.promise).mockResolvedValueOnce(response('Other'));
      click('Zapisz kontakt');
      await visible('Zapisywanie');
      TestBed.inject(Session).identityRevision.update(value => value + 1);
      await visible('Other');
      expect(fetchPage.mock.calls[5][1].signal.aborted).toBe(true);
      pending.resolve(Response.json(fresh));
      await pending.promise;
      TestBed.tick();
      expect(root.querySelector('form')).toBeNull();
      expect(root.textContent).not.toContain('Zapisano zmiany');
      expect(fetchPage).toHaveBeenCalledTimes(7);
    });
  });

  it('reads fresh details, hides the list and returns to a refreshed page with the draft intact', async () => {
    await contactDraft();
    fetchPage.mockResolvedValueOnce(Response.json(detail)).mockResolvedValueOnce(contacts());
    click('Otwórz');
    await visible('Kontakt — Anna Nowa');
    expect(root.textContent).toContain('new@example.test');
    expect(root.querySelector('li')).toBeNull();
    expect(fetchPage.mock.calls[2][0]).toBe('http://127.0.0.1:4200/api/contacts/' + contactId);
    click('Wróć do kontaktów');
    await visible('Anna Test');
    expect(root.textContent).not.toContain('new@example.test');
    expect(root.querySelector('input')!.value).toBe(' Jan ');
    expect(fetchPage.mock.calls[3][0]).toBe(fetchPage.mock.calls[1][0]);
  });

  it.each([[401, 'Sesja wygasła'], [403, 'Brak uprawnień'], [404, 'Nie znaleziono']] as const)(
    'hides stale contact data on detail %i', async (status, text) => {
      fetchPage.mockResolvedValueOnce(customers()).mockResolvedValueOnce(contacts())
        .mockResolvedValueOnce(new Response(null, { status }));
      await openContacts();
      await visible('Anna Test');
      click('Otwórz');
      await visible(text);
      expect(root.textContent).not.toContain('Anna Test');
      expect(root.textContent).not.toContain('test@example.test');
    });

  it.each([{ id }, { customerId: null }, { customerId: contactId }])(
    'rejects a mismatched contact or customer %j', async override => {
      fetchPage.mockResolvedValueOnce(customers()).mockResolvedValueOnce(contacts())
        .mockResolvedValueOnce(Response.json({ ...detail, ...override }));
      await openContacts();
      await visible('Anna Test');
      click('Otwórz');
      await visible('Nie znaleziono');
      expect(root.textContent).not.toContain('new@example.test');
    });

  it('never follows a URL supplied as a contact ID', async () => {
    fetchPage.mockResolvedValueOnce(customers()).mockResolvedValueOnce(contacts(id, 'https://example.test'));
    await openContacts();
    await visible('Anna Test');
    click('Otwórz');
    await visible('Nie udało się pobrać');
    expect(fetchPage).toHaveBeenCalledTimes(2);
  });

  it('aborts pending details and drops the customer on identity change', async () => {
    const slow = pendingResponse();
    fetchPage.mockResolvedValueOnce(customers()).mockResolvedValueOnce(contacts())
      .mockReturnValueOnce(slow.promise).mockResolvedValueOnce(response('Other'));
    await openContacts();
    await visible('Anna Test');
    click('Otwórz');
    await visible('Wczytywanie');
    TestBed.inject(Session).identityRevision.update(value => value + 1);
    await visible('Other');
    expect(fetchPage.mock.calls[2][1].signal.aborted).toBe(true);
    slow.resolve(Response.json(detail));
    await slow.promise;
    TestBed.tick();
    expect(root.textContent).not.toContain('new@example.test');
    expect(root.textContent).not.toContain('Demo');
  });

  it('uses the selected customer, clears contacts on paging and retries the failed page', async () => {
    fetchPage.mockResolvedValueOnce(customers()).mockResolvedValueOnce(contacts())
      .mockResolvedValueOnce(new Response(null, { status: 500 }))
      .mockResolvedValueOnce(Response.json({ page: 2, pageSize: 20, totalCount: 21,
        items: [{ id: '2', customerId: id, firstName: 'Jan', lastName: 'Test', isActive: false }] }));
    await openContacts();
    await visible('Anna Test');
    expect(root.textContent).toContain('Kierownik');
    expect(root.textContent).toContain('Strona 1 z 2');
    click('Następna');
    await visible('Spróbuj ponownie');
    expect(root.textContent).not.toContain('Anna Test');
    click('Spróbuj ponownie');
    await visible('Jan Test');
    expect(fetchPage.mock.calls.slice(1).map(([url]) => url)).toEqual([1, 2, 2].map(page =>
      `http://127.0.0.1:4200/api/contacts?customerId=${id}&page=${page}&pageSize=20`));
  });

  it.each([[401, 'Sesja wygasła'], [403, 'Brak uprawnień do odczytu kontaktów']] as const)(
    'clears visible contacts on HTTP %i', async (status, message) => {
      fetchPage.mockResolvedValueOnce(customers()).mockResolvedValueOnce(contacts())
        .mockResolvedValueOnce(new Response(null, { status }));
      await openContacts();
      await visible('Anna Test');
      click('Odśwież');
      await visible(message);
      expect(root.querySelector('li')).toBeNull();
      expect(TestBed.inject(Session).state()).toBe(status === 401 ? 'expired' : 'authenticated');
    });

  it('discards mismatched rows and distinguishes an empty result on retry', async () => {
    fetchPage.mockResolvedValueOnce(customers()).mockResolvedValueOnce(contacts('another'))
      .mockResolvedValueOnce(Response.json({ items: [], page: 1, pageSize: 20, totalCount: 0 }));
    await openContacts();
    await visible('Spróbuj ponownie');
    expect(root.textContent).not.toContain('Anna Test');
    click('Spróbuj ponownie');
    await visible('nie ma jeszcze kontaktów');
  });

  it('aborts pending contacts on return and ignores a late 401', async () => {
    const slow = pendingResponse();
    fetchPage.mockResolvedValueOnce(customers()).mockReturnValueOnce(slow.promise)
      .mockResolvedValueOnce(customers());
    await openContacts();
    await visible('Pobieranie kontaktów');
    click('Wróć do klientów');
    await visible('Dodaj klienta');
    expect(fetchPage.mock.calls[1][1].signal.aborted).toBe(true);
    slow.resolve(new Response(null, { status: 401 }));
    await visible('Demo');
    expect(TestBed.inject(Session).state()).toBe('authenticated');
  });

  const activities = (customerId: string | null = id) => Response.json({
    items: [{ id: 'a', customerId, contactId: customerId ? null : 'contact', subject: 'Rozmowa z Anną',
      kind: 'Call', status: 'InProgress', dueAt: '2030-01-02T01:15:00+02:00' }],
    page: 1, pageSize: 20, totalCount: 1,
  });

  async function openActivities() {
    render();
    await visible('Demo');
    click('Aktywności');
  }

  it('allows only quick-create values and projects the payload onto the fixed endpoint', async () => {
    const session = TestBed.inject(Session);
    const signal = new AbortController().signal;
    const draft = { kind: 'Note', status: 'Planned', subject: 'Test', description: null, dueAt: null } as const;
    for (const extra of [{ kind: 'Call' }, { status: 'Completed' }, { status: 'Cancelled' }]) {
      await expect(session.createActivity({ type: 'customer', id }, { ...draft, ...extra } as typeof draft, signal)).rejects.toThrow();
    }
    expect(fetchPage).not.toHaveBeenCalled();
    const dirty = { ...draft, customerId: 'other', contactId: id, tenantId: id, customFields: { x: 1 },
      createdAt: 'now', completedAt: 'now', startsAt: 'now', version: 1 };
    fetchPage.mockResolvedValueOnce(new Response(null, { status: 201 }));
    await session.createActivity({ type: 'customer', id }, dirty, signal);
    expect(fetchPage).toHaveBeenCalledWith('http://127.0.0.1:4200/api/activities', expect.objectContaining({
      method: 'POST', redirect: 'error', mode: 'same-origin', signal,
    }));
    expect(JSON.parse(fetchPage.mock.calls[0][1].body)).toEqual({ ...draft, customerId: id });
  });

  it('converts local minutes including past dates and rejects invalid calendar values', () => {
    expect(utcDeadline('')).toBeNull();
    expect(utcDeadline('2020-01-02T01:30')).toBe(new Date(2020, 0, 2, 1, 30).toISOString());
    for (const value of ['2025-02-29T12:00', 'bad', '2025-02-28T12:00Z']) {
      expect(() => utcDeadline(value)).toThrow();
    }
  });

  async function startDraft() {
    fetchPage.mockResolvedValueOnce(customers()).mockResolvedValueOnce(activities());
    await openActivities();
    await visible('Rozmowa z Anną');
    click('Dodaj aktywność');
    await visible('Zapisz aktywność');
    change('input', 'Szkic');
  }

  it('rejects blank and oversized text and locks submit until a single 201, even if refresh fails', async () => {
    await startDraft();
    for (const text of ['  ', 'a'.repeat(201)]) {
      change('input', text);
      click('Zapisz aktywność');
      await visible('Podaj temat');
    }
    const description = root.querySelector('textarea')!;
    change('input', 'Test');
    description.value = 'a'.repeat(4001);
    description.dispatchEvent(new Event('input'));
    click('Zapisz aktywność');
    await visible('Skróć opis');
    expect(fetchPage).toHaveBeenCalledTimes(2);
    description.value = 'a'.repeat(4000);
    description.dispatchEvent(new Event('input'));
    const slow = pendingResponse();
    fetchPage.mockReturnValueOnce(slow.promise).mockRejectedValueOnce(new Error());
    click('Zapisz aktywność');
    click('Zapisz aktywność');
    await visible('Zapisywanie');
    expect(fetchPage).toHaveBeenCalledTimes(3);
    slow.resolve(new Response(null, { status: 201 }));
    await visible('Nie udało się pobrać aktywności');
    expect(root.textContent).toContain('Zapisano aktywność');
    expect(root.querySelector('form')).toBeNull();
    expect(fetchPage).toHaveBeenCalledTimes(4);
  });

  it.each([[400, 'Firma wymaga'], [403, 'Brak uprawnień'], [500, 'potwierdzić'], [0, 'potwierdzić']] as const)(
    'keeps the draft and never retries after %i', async (status, message) => {
      await startDraft();
      if (status) fetchPage.mockResolvedValueOnce(Response.json({
        errors: { 'CustomFields.reason': ['A value is required.'] },
      }, { status }));
      else fetchPage.mockRejectedValueOnce(new Error());
      click('Zapisz aktywność');
      await visible(message);
      expect(root.querySelector('input')?.value).toBe('Szkic');
      expect(fetchPage).toHaveBeenCalledTimes(3);
    });

  it('rejects invalid pages and does not fetch activities without a valid page', async () => {
    for (const page of [0, -1, 1.5, NaN]) {
      await expect(TestBed.inject(Session).activities(id, page, '', '', new AbortController().signal))
        .rejects.toThrow();
    }
    expect(fetchPage).not.toHaveBeenCalled();
  });

  it.each([null, 'other'])('rejects customerId %s, retries and shows empty filtered results', async customerId => {
    fetchPage.mockResolvedValueOnce(customers()).mockResolvedValueOnce(activities(customerId))
      .mockResolvedValueOnce(activities())
      .mockResolvedValueOnce(Response.json({ items: [], page: 1, pageSize: 20, totalCount: 0 }));
    await openActivities();
    await visible('Spróbuj ponownie');
    expect(root.querySelector('li')).toBeNull();
    click('Spróbuj ponownie');
    await visible('Rozmowa z Anną');
    expect(root.querySelector('time')?.textContent).toContain('23:15 UTC');
    expect(root.querySelector('li')?.textContent).toContain('W toku');
    change('select', 'Meeting');
    await visible('Brak aktywności');
    expect(root.querySelector('li')).toBeNull();
    expect(fetchPage.mock.calls[3][0]).toBe(
      `http://127.0.0.1:4200/api/activities?customerId=${id}&page=1&pageSize=20&kind=Meeting`);
  });

  it.each([[401, 'Sesja wygasła'], [403, 'Brak uprawnień do odczytu aktywności']] as const)(
    'clears activities on HTTP %i and ignores superseded results', async (status, message) => {
      const slow = pendingResponse();
      fetchPage.mockResolvedValueOnce(customers()).mockResolvedValueOnce(activities())
        .mockReturnValueOnce(slow.promise).mockResolvedValueOnce(new Response(null, { status }));
      await openActivities();
      await visible('Rozmowa z Anną');
      click('Odśwież');
      await visible('Pobieranie aktywności');
      expect(root.querySelector('li')).toBeNull();
      change('select', 'Note');
      await visible(message);
      expect(fetchPage.mock.calls[2][1].signal.aborted).toBe(true);
      slow.resolve(activities());
      await new Promise(resolve => setTimeout(resolve, 10));
      expect(root.textContent).toContain(message);
      expect(root.querySelector('li')).toBeNull();
      expect(TestBed.inject(Session).state()).toBe(status === 401 ? 'expired' : 'authenticated');
    });
});
