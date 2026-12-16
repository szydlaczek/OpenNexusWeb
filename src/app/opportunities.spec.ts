import { TestBed } from '@angular/core/testing';
import { vi } from 'vitest';
import { Opportunities } from './opportunities';
import { IDENTITY, Session } from './session';

describe('Sales opportunities', () => {
  const request = vi.fn();
  const client = {
    token: 'test', init: async () => true, isTokenExpired: () => false, clearToken: vi.fn(),
    tokenParsed: { sub: 'reader', tenant_id: 'first' }, onAuthRefreshSuccess: () => {},
  };
  const row = { title: 'Oferta', status: 'Open', id: 'private-id', customerId: 'private-customer',
    stageId: 'private-stage', contactId: 'private-contact', customFields: { marker: 'private-field' } };
  const page = (number = 1, items = [row], totalCount = 21) =>
    Response.json({ page: number, pageSize: 20, items, totalCount });
  let root: HTMLElement;
  const visible = (text: string) => vi.waitFor(() => expect(root.textContent).toContain(text));
  const click = (text: string) => [...root.querySelectorAll('button')]
    .find(button => button.textContent.trim() === text)!.click();

  beforeEach(async () => {
    client.tokenParsed.tenant_id = 'first';
    vi.stubGlobal('fetch', request.mockReset());
    TestBed.configureTestingModule({ providers: [{ provide: IDENTITY, useValue: client }] });
    await TestBed.inject(Session).initialize();
  });
  afterEach(() => { vi.unstubAllGlobals(); vi.unstubAllEnvs(); });

  function render() {
    const fixture = TestBed.createComponent(Opportunities);
    root = fixture.nativeElement;
    fixture.detectChanges();
  }

  it('reads only the requested pages and displays titles and Polish statuses as text', async () => {
    request.mockResolvedValueOnce(page()).mockResolvedValueOnce(page(2, [{ ...row, title: '<b>Druga</b>', status: 'Won' }]))
      .mockResolvedValueOnce(page(1, [{ ...row, status: 'Lost' }]));
    render();
    await visible('Otwarta');
    expect(root.textContent).toContain('Liczba szans: 21 · Strona 1 z 2');
    click('Następna');
    await visible('Wygrana');
    expect(root.textContent).toContain('Liczba szans: 21 · Strona 2 z 2');
    expect(root.textContent).toContain('<b>Druga</b>');
    expect(root.innerHTML).not.toContain('private-');
    expect(root.querySelector('li b, li a, li button, input')).toBeNull();
    click('Poprzednia');
    await visible('Przegrana');
    expect(request.mock.calls.map(([url]) => url)).toEqual([1, 2, 1].map(n =>
      'http://127.0.0.1:4200/api/sales/opportunities?page=' + n + '&pageSize=20'));
  });

  const id = '40000000-0000-4000-8000-000000000001';
  const selected = { ...row, id };
  const detail = { ...selected, title: 'Aktualna', status: 'Won', expectedCloseOn: '2028-02-29',
    description: '<b>Opis</b>\nTekst' };

  const transition = {
    key: 'transition', isGranted: true, httpMethod: 'POST', route: '/api/sales/opportunities/{id}/status',
    expectedVersionLocation: 'body.expectedVersion', requiredPermissions: ['sales.opportunities.update'],
    allowedRecordStatuses: ['Open', 'Won', 'Lost'], transitions: [{ from: 'Open', to: 'Won' }],
    conditionalPermissions: [{ condition: 'reopening', isGranted: false }],
  };
  const metadata = (operations: object[] = [transition]) =>
    Response.json({ entityType: 'sales.opportunity', scope: 'entity', operations });

  const lostOnly = { ...transition, transitions: [{ from: 'Open', to: 'Lost' }] };
  const reason = '<b>Inna oferta</b>';
  const type = (value: string) => {
    const draft = root.querySelector('textarea')!;
    draft.value = value;
    draft.dispatchEvent(new Event('input'));
  };
  async function loss() {
    request.mockResolvedValueOnce(page(1, [selected])).mockResolvedValueOnce(Response.json({ ...selected, version: 7 }))
      .mockResolvedValueOnce(metadata([lostOnly]));
    render();
    await visible('Oferta');
    click('Otwórz');
    await visible('Oznacz jako przegraną');
    expect(root.textContent).not.toContain('Oznacz jako wygraną');
    click('Oznacz jako przegraną');
    await visible('Potwierdź przegraną');
    type(reason);
  }

  it('checks the raw UTF-16 limit before trim, preserves a rejected draft and reads the reason as plain text', async () => {
    await loss();
    for (const value of ['  \u0085 ', '😀'.repeat(500) + ' ']) {
      type(value);
      click('Potwierdź przegraną');
      await visible('Sprawdź przyczynę');
      expect(request).toHaveBeenCalledTimes(3);
    }
    const draft = ' ' + 'x'.repeat(999);
    type(draft);
    await vi.waitFor(() => expect(root.querySelector('[role=alert]')).toBeNull());
    request.mockResolvedValueOnce(new Response(draft, { status: 400 }));
    click('Potwierdź przegraną');
    await visible('Sprawdź przyczynę');
    await vi.waitFor(() => expect(root.querySelector('textarea')?.value).toBe(draft));
    expect(request).toHaveBeenCalledTimes(4);
    expect(root.textContent).not.toContain(draft.trim());
    const lost = { ...selected, status: 'Lost', version: 8 };
    request.mockResolvedValueOnce(Response.json(lost)).mockResolvedValueOnce(Response.json({ ...lost, lostReason: reason }))
      .mockResolvedValueOnce(metadata([lostOnly]));
    type('  ' + reason + '\n');
    click('Potwierdź przegraną');
    click('Potwierdź przegraną');
    await visible(reason);
    expect(root.querySelector('b, textarea')).toBeNull();
    expect(request.mock.calls[4][0]).toBe(request.mock.calls[1][0] + '/status');
    expect(JSON.parse(request.mock.calls[4][1].body)).toEqual({ status: 'Lost', expectedVersion: 7, reason });
    expect(request).toHaveBeenCalledTimes(7);
    request.mockResolvedValueOnce(page(1, [Object.assign({}, lost, { lostReason: reason })]));
    click('Wróć do szans sprzedaży');
    await visible('Strona 1');
    expect(root.textContent).not.toContain(reason);
  });

  it.each([[401, 'Sesja wygasła'], [403, 'Brak uprawnień'], [409, 'uległa zmianie'],
    [500, 'potwierdzić zapisu']] as const)('clears the reason and never retries Lost on %i', async (status, message) => {
    await loss();
    request.mockResolvedValueOnce(new Response(reason, { status }));
    click('Potwierdź przegraną');
    await visible(message);
    expect(root.textContent).not.toContain(reason);
    expect(root.querySelector('textarea')).toBeNull();
    expect(request).toHaveBeenCalledTimes(4);
    if (status === 409) {
      request.mockResolvedValueOnce(Response.json({ ...selected, version: 8 })).mockResolvedValueOnce(metadata([lostOnly]));
      click('Odśwież szczegóły');
      await visible('Oznacz jako przegraną');
      click('Oznacz jako przegraną');
      await visible('Potwierdź przegraną');
      expect(root.querySelector('textarea')?.value).toBe('');
      expect(request).toHaveBeenCalledTimes(6);
    }
  });

  it('clears the reason on cancellation and identity change', async () => {
    await loss();
    click('Anuluj');
    await visible('Oznacz jako przegraną');
    click('Oznacz jako przegraną');
    await visible('Potwierdź przegraną');
    expect(root.querySelector('textarea')?.value).toBe('');
    type(reason);
    request.mockResolvedValueOnce(page(1, [], 0));
    client.tokenParsed.tenant_id = 'second';
    client.onAuthRefreshSuccess();
    await visible('Brak szans sprzedaży');
    expect(root.querySelector('textarea')).toBeNull();
    expect(request.mock.calls.every(([, options]) => options.method !== 'POST')).toBe(true);
  });

  const conditional = { condition: 'reopening', isGranted: true, requiredPermissions: ['sales.pipelines.read'] };
  const reopening = { ...transition, conditionalPermissions: [conditional],
    transitions: [{ from: 'Won', to: 'Open' }, { from: 'Lost', to: 'Open' }] };
  async function closed(operation: object, status = 'Won') {
    const item = { ...selected, status, version: 8, lostReason: status === 'Lost' ? reason : null };
    request.mockResolvedValueOnce(page(1, [item])).mockResolvedValueOnce(Response.json(item))
      .mockResolvedValueOnce(metadata([operation]));
    render();
    await visible('Oferta');
    click('Otwórz');
    await visible(status === 'Won' ? 'Status: Wygrana' : 'Status: Przegrana');
  }

  it.each([
    { isGranted: false }, { transitions: [{ from: 'Lost', to: 'Open' }] }, { allowedRecordStatuses: ['Open'] },
    { conditionalPermissions: [] }, { conditionalPermissions: [conditional, conditional] },
    { conditionalPermissions: [{ ...conditional, isGranted: false }] },
    { conditionalPermissions: [{ ...conditional, condition: 'other' }] },
    { conditionalPermissions: [{ ...conditional, requiredPermissions: ['customers.read'] }] },
  ])('keeps details readable without an unambiguous reopening grant %#', async overrides => {
    await closed({ ...reopening, ...overrides });
    expect(root.textContent).not.toContain('Otwórz ponownie');
    expect(request).toHaveBeenCalledTimes(3);
  });

  it.each(['Won', 'Lost'])('reopens %s only on confirmation and omits the reason', async status => {
    await closed(reopening, status);
    click('Otwórz ponownie');
    await visible('Potwierdź ponowne otwarcie');
    expect(request).toHaveBeenCalledTimes(3);
    const opened = { ...selected, version: 9 };
    request.mockResolvedValueOnce(Response.json(opened)).mockResolvedValueOnce(Response.json(opened))
      .mockResolvedValueOnce(metadata());
    click('Potwierdź ponowne otwarcie');
    click('Potwierdź ponowne otwarcie');
    await visible('Status: Otwarta');
    expect(root.textContent).not.toContain(reason);
    expect(request.mock.calls[3][0]).toBe(request.mock.calls[1][0] + '/status');
    expect(JSON.parse(request.mock.calls[3][1].body)).toEqual({ status: 'Open', expectedVersion: 8 });
    expect(request.mock.calls[4][0]).toBe(request.mock.calls[1][0]);
    expect(request).toHaveBeenCalledTimes(6);
  });

  it.each([[400, 'Nie otwarto szansy'], [403, 'Brak uprawnień'], [409, 'uległa zmianie']] as const)(
    'requires a fresh read after reopening returns %i', async (status, message) => {
      await closed(reopening, 'Lost');
      click('Otwórz ponownie');
      await visible('Potwierdź ponowne otwarcie');
      request.mockResolvedValueOnce(new Response(null, { status }));
      click('Potwierdź ponowne otwarcie');
      await visible(message);
      expect(root.textContent).not.toContain(reason);
      expect(root.textContent).not.toContain('Otwórz ponownie');
      expect(request).toHaveBeenCalledTimes(4);
      request.mockResolvedValueOnce(Response.json({ ...selected, version: 9 })).mockResolvedValueOnce(metadata());
      click('Odśwież szczegóły');
      await visible('Status: Otwarta');
      expect(request).toHaveBeenCalledTimes(6);
    });

  async function confirm() {
    request.mockResolvedValueOnce(page(1, [selected]))
      .mockResolvedValueOnce(Response.json({ ...selected, version: 5 })).mockResolvedValueOnce(metadata());
    render();
    await visible('Oferta');
    click('Otwórz');
    await visible('Oznacz jako wygraną');
    click('Oznacz jako wygraną');
    await visible('Potwierdź wygraną');
    expect(request).toHaveBeenCalledTimes(3);
  }

  it('requires explicit confirmation and reads back the won opportunity after one POST', async () => {
    await confirm();
    click('Anuluj');
    await visible('Oznacz jako wygraną');
    click('Oznacz jako wygraną');
    await visible('Potwierdź wygraną');
    const won = { ...detail, version: 6 };
    request.mockResolvedValueOnce(Response.json(won)).mockResolvedValueOnce(Response.json(won)).mockResolvedValueOnce(metadata());
    click('Potwierdź wygraną');
    click('Potwierdź wygraną');
    await visible('Status: Wygrana');
    expect(root.textContent).not.toContain('Oznacz jako');
    expect(request.mock.calls[3][0]).toBe(request.mock.calls[1][0] + '/status');
    expect(request.mock.calls[3][1].method).toBe('POST');
    expect(JSON.parse(request.mock.calls[3][1].body)).toEqual({ expectedVersion: 5, status: 'Won' });
    expect(request.mock.calls[4][0]).toBe(request.mock.calls[1][0]);
    expect(request).toHaveBeenCalledTimes(6);
  });

  it.each([[403, 'Brak uprawnień'], [404, 'niedostępna'], [409, 'uległa zmianie'],
    [401, 'Sesja wygasła'], [500, 'potwierdzić zapisu']] as const)('clears data and never retries on %i', async (status, message) => {
    await confirm();
    request.mockResolvedValueOnce(new Response(null, { status }));
    click('Potwierdź wygraną');
    await visible(message);
    expect(root.textContent).not.toMatch(/Oferta|Oznacz jako|Potwierdź wygraną/);
    expect(request).toHaveBeenCalledTimes(4);
    if (status === 409) {
      request.mockResolvedValueOnce(Response.json({ ...selected, version: 6 })).mockResolvedValueOnce(metadata());
      click('Odśwież szczegóły');
      await visible('Oznacz jako wygraną');
      expect(root.textContent).not.toContain('Potwierdź wygraną');
      expect(request).toHaveBeenCalledTimes(6);
    }
  });

  it.each([
    [transition, transition], [{ ...transition, isGranted: false }],
    [{ ...transition, transitions: [{ from: 'Won', to: 'Open' }] }],
    [{ ...transition, route: '/api/other' }],
  ].map(operations => ({ operations })))('requires an unambiguous granted Open to Won operation %#', async ({ operations }) => {
    request.mockResolvedValueOnce(page(1, [selected])).mockResolvedValueOnce(Response.json({ ...selected, version: 5 }))
      .mockResolvedValueOnce(metadata(operations));
    render();
    await visible('Oferta');
    click('Otwórz');
    await visible('Status: Otwarta');
    expect(root.textContent).not.toContain('Oznacz jako');
  });

  it('aborts a pending win on tenant change and ignores its response', async () => {
    await confirm();
    let finish!: (response: Response) => void;
    request.mockReturnValueOnce(new Promise<Response>(resolve => { finish = resolve; })).mockResolvedValueOnce(page(1, [], 0));
    click('Potwierdź wygraną');
    client.tokenParsed.tenant_id = 'second';
    client.onAuthRefreshSuccess();
    await visible('Brak szans sprzedaży');
    expect(request.mock.calls[3][1].signal.aborted).toBe(true);
    finish(Response.json({ ...detail, version: 6 }));
    await new Promise(resolve => setTimeout(resolve, 0));
    expect(request).toHaveBeenCalledTimes(5);
    expect(root.querySelector('h2')).toBeNull();
  });

  function select(status: string) {
    const filter = root.querySelector('select')!;
    filter.value = status;
    filter.dispatchEvent(new Event('change'));
  }

  it('resets from page two, pages and refreshes with the filter, then clears it', async () => {
    const won = { ...selected, status: 'Won' };
    request.mockResolvedValueOnce(page()).mockResolvedValueOnce(page(2))
      .mockResolvedValueOnce(page(1, [won])).mockResolvedValueOnce(page(2, [won]))
      .mockResolvedValueOnce(page(2, [{ ...won, title: 'Odświeżona' }])).mockResolvedValueOnce(Response.json(detail))
      .mockResolvedValueOnce(page(2, [won])).mockResolvedValueOnce(page());
    render();
    await visible('Strona 1');
    click('Następna');
    await visible('Strona 2');
    select('Won');
    await visible('Wygrana');
    expect(root.textContent).toContain('Strona 1');
    click('Następna');
    await visible('Strona 2');
    click('Odśwież');
    await visible('Odświeżona');
    await visible('Strona 2');
    click('Otwórz');
    await visible('Aktualna');
    click('Wróć do szans sprzedaży');
    await visible('Strona 2');
    expect(root.querySelector('select')?.value).toBe('Won');
    select('');
    await visible('Otwarta');
    expect(root.textContent).toContain('Strona 1');
    expect(request.mock.calls.map(([url]) => url.split('/opportunities')[1])).toEqual([
      '?page=1&pageSize=20', '?page=2&pageSize=20', '?page=1&pageSize=20&status=Won',
      '?page=2&pageSize=20&status=Won', '?page=2&pageSize=20&status=Won', '/' + id,
      '?page=2&pageSize=20&status=Won', '?page=1&pageSize=20',
    ]);
  });

  it('ignores a late filter result and distinguishes no matches from an empty company', async () => {
    let finish!: (response: Response) => void;
    request.mockResolvedValueOnce(page()).mockReturnValueOnce(new Promise<Response>(resolve => { finish = resolve; }))
      .mockResolvedValueOnce(page(1, [], 0)).mockResolvedValueOnce(page(1, [], 0));
    render();
    await visible('Oferta');
    select('Open');
    await visible('Pobieranie');
    select('Lost');
    await visible('Brak szans pasujących');
    expect(request.mock.calls[1][1].signal.aborted).toBe(true);
    expect(request.mock.calls[2][0]).toMatch(/&status=Lost$/);
    finish(page());
    await new Promise(resolve => setTimeout(resolve, 0));
    expect(root.textContent).not.toMatch(/Oferta|w tej firmie/);
    client.tokenParsed.tenant_id = 'second';
    client.onAuthRefreshSuccess();
    await visible('Brak szans sprzedaży w tej firmie');
    expect(root.querySelector('select')?.value).toBe('');
    expect(request.mock.calls[3][0]).toMatch(/[?]page=1&pageSize=20$/);
  });

  it('reads fresh plain text and a calendar date, then re-fetches page two', async () => {
    vi.stubEnv('TZ', 'America/Los_Angeles');
    request.mockResolvedValueOnce(page()).mockResolvedValueOnce(page(2, [selected]))
      .mockResolvedValueOnce(Response.json(detail)).mockResolvedValueOnce(page(2, [detail]));
    render();
    await visible('Strona 1');
    click('Następna');
    await visible('Strona 2');
    click('Otwórz');
    await visible('Aktualna');
    expect(root.textContent).toContain('Wygrana');
    expect(root.textContent).toContain(detail.description);
    expect(root.querySelector('time')?.textContent).toBe('29.02.2028');
    expect(root.querySelector('time')?.getAttribute('datetime')).toBe(detail.expectedCloseOn);
    expect(root.querySelector('b, li, form, a')).toBeNull();
    expect(root.innerHTML).not.toContain('private-');
    expect(root.innerHTML).not.toContain(id);
    expect(request.mock.calls[2][0]).toBe('http://127.0.0.1:4200/api/sales/opportunities/' + id);
    click('Wróć do szans sprzedaży');
    await visible('Strona 2');
    expect(root.textContent).toContain('Aktualna');
    expect(request.mock.calls[3][0]).toBe(request.mock.calls[1][0]);
    expect(request).toHaveBeenCalledTimes(4);
  });

  it('keeps absent dates and descriptions empty', async () => {
    request.mockResolvedValueOnce(page(1, [selected]))
      .mockResolvedValueOnce(Response.json({ ...selected, description: null, expectedCloseOn: null }));
    render();
    await visible('Oferta');
    click('Otwórz');
    await visible('Brak opisu');
    expect(root.textContent).toContain('nie określono');
    expect(root.querySelector('time')).toBeNull();
  });

  it('never opens malformed record IDs', async () => {
    request.mockResolvedValueOnce(page(1, [{ ...row, id: '../customers' }]));
    render();
    await visible('Oferta');
    expect(root.querySelector('li button')).toBeNull();
    await expect(TestBed.inject(Session).opportunity('../customers', new AbortController().signal)).rejects.toThrow();
    expect(request).toHaveBeenCalledTimes(1);
  });

  it.each([[401, 'Sesja wygasła'], [403, 'Brak uprawnień'], [404, 'niedostępna'], [200, 'niedostępna']] as const)(
    'discards rows without fallback on %i or mismatched ID', async (status, message) => {
      request.mockResolvedValueOnce(page(1, [selected]))
        .mockResolvedValueOnce(Response.json({ ...detail, id: id.slice(0, -1) + '2' }, { status }));
      render();
      await visible('Oferta');
      click('Otwórz');
      await visible(message);
      expect(root.textContent).not.toMatch(/Oferta|Aktualna/);
      expect(root.querySelector('li, h2')).toBeNull();
      expect(request).toHaveBeenCalledTimes(2);
    });

  it.each(['return', 'tenant'])('ignores late detail JSON after %s', async action => {
    let finish!: (value: unknown) => void;
    const json = vi.fn(() => new Promise(resolve => { finish = resolve; }));
    request.mockResolvedValueOnce(page(1, [selected])).mockResolvedValueOnce({ status: 200, json })
      .mockResolvedValueOnce(page(1, [], 0));
    render();
    await visible('Oferta');
    click('Otwórz');
    await vi.waitFor(() => expect(json).toHaveBeenCalled());
    if (action === 'return') click('Wróć do szans sprzedaży');
    else {
      client.tokenParsed.tenant_id = 'second';
      client.onAuthRefreshSuccess();
    }
    await visible('Brak szans sprzedaży');
    expect(request.mock.calls[1][1].signal.aborted).toBe(true);
    finish(detail);
    await new Promise(resolve => setTimeout(resolve, 0));
    expect(root.textContent).not.toContain('Aktualna');
  });

  it.each([401, 403])('drops the previous page on %i', async status => {
    request.mockResolvedValueOnce(page()).mockResolvedValueOnce(new Response(null, { status }));
    render();
    await visible('Oferta');
    click('Odśwież');
    await visible(status === 401 ? 'Sesja wygasła' : 'Brak uprawnień');
    expect(root.querySelector('li, nav')).toBeNull();
    expect(request).toHaveBeenCalledTimes(2);
  });

  it('rejects an unexpected status and distinguishes an empty retry', async () => {
    request.mockResolvedValueOnce(page(1, [{ ...row, status: 'private-status' }]))
      .mockResolvedValueOnce(page(1, [], 0));
    render();
    await visible('Nie udało się pobrać');
    expect(root.textContent).not.toContain('private-');
    click('Spróbuj ponownie');
    await visible('Brak szans sprzedaży');
  });

  it('aborts page two on tenant switch and ignores its late result', async () => {
    let finish!: (response: Response) => void;
    request.mockResolvedValueOnce(page()).mockReturnValueOnce(new Promise<Response>(resolve => { finish = resolve; }))
      .mockResolvedValueOnce(page(1, [], 0));
    render();
    await visible('Oferta');
    click('Następna');
    await visible('Pobieranie');
    client.tokenParsed.tenant_id = 'second';
    client.onAuthRefreshSuccess();
    await visible('Brak szans sprzedaży');
    expect(request.mock.calls[1][1].signal.aborted).toBe(true);
    expect(request.mock.calls[2][0]).toContain('?page=1&');
    finish(page(2));
    await new Promise(resolve => setTimeout(resolve, 0));
    expect(root.textContent).not.toContain('Oferta');
  });
});
