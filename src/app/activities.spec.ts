import { TestBed } from '@angular/core/testing';
import { vi } from 'vitest';
import { Activities } from './activities';
import { IDENTITY, Session, validUtcDay } from './session';

describe('Activities directory', () => {
  const request = vi.fn();
  const client = {
    token: 'test', init: async () => true, isTokenExpired: () => false, clearToken: vi.fn(),
    tokenParsed: { sub: 'reader', tenant_id: 'first' }, onAuthRefreshSuccess: () => {},
  };
  const row = { id: 'a', version: 1, subject: 'Telefon', kind: 'Call', status: 'Planned', dueAt: '2030-01-02T01:15:00+02:00' };
  const page = () => Response.json({ page: 1, pageSize: 20, totalCount: 21, items: [{
    ...row, customerId: 'private-id', contactId: null, customerName: 'private-name',
    customFields: { code: 'private-field' }, description: 'private-description',
  }] });
  const empty = () => Response.json({ page: 1, pageSize: 20, totalCount: 0, items: [] });
  let root: HTMLElement;
  const visible = (text: string) => vi.waitFor(() => expect(root.textContent).toContain(text));
  const click = (text: string) => [...root.querySelectorAll('button')]
    .find(item => item.textContent.trim() === text)!.click();
  function select(index: number, value: string) {
    const control = root.querySelectorAll('select')[index];
    control.value = value;
    control.dispatchEvent(new Event('change'));
  }

  beforeEach(async () => {
    client.tokenParsed.tenant_id = 'first';
    vi.stubGlobal('fetch', request.mockReset());
    TestBed.configureTestingModule({ providers: [{ provide: IDENTITY, useValue: client }] });
    await TestBed.inject(Session).initialize();
  });
  afterEach(() => { vi.unstubAllGlobals(); vi.unstubAllEnvs(); });

  function render() {
    const fixture = TestBed.createComponent(Activities);
    root = fixture.nativeElement;
    fixture.detectChanges();
  }

  const id = '10000000-0000-4000-8000-000000000001';
  const input = { subject: 'Szkic', kind: 'Task', status: 'Planned', description: null, dueAt: null } as const;
  const created = () => Response.json({ ...input, id, customerId: null, contactId: null }, { status: 201 });

  describe('Task transitions', () => {
    const task = { ...row, id, version: 4, kind: 'Task', subject: 'Raport' };
    const action = 'Oznacz jako ukończone';
    const operation = {
      key: 'complete', httpMethod: 'POST', route: '/api/activities/{id}/complete',
      isGranted: true, requiredPermissions: ['activities.update'], expectedVersionLocation: 'body.expectedVersion',
      constraints: ['task-only'], conditionalPermissions: [], allowedRecordStatuses: ['Planned', 'InProgress'],
      transitions: [{ from: 'Planned', to: 'Completed' }, { from: 'InProgress', to: 'Completed' }],
    };
    const meta = (operations: object[] = [operation]) =>
      Response.json({ entityType: 'activities.activity', scope: 'entity', operations });
    const tasks = (items: object[] = [task], page = 1) => Response.json({ items, page, pageSize: 20, totalCount: 21 });
    const completed = () => Response.json({ ...task, status: 'Completed', version: 5, completedAt: '2030-01-01T00:00:00Z' });

    const reopen = { ...operation, key: 'reopen', route: '/api/activities/{id}/reopen',
      allowedRecordStatuses: ['Completed'], transitions: [{ from: 'Completed', to: 'Planned' }] };
    const finished = { ...task, status: 'Completed' };
    const again = 'Otwórz ponownie';

    it.each([[operation], [reopen, reopen], [{ ...reopen, isGranted: false }],
      [{ ...reopen, transitions: [{ from: 'Completed', to: 'InProgress' }] }]].map(operations => ({ operations })))(
      'requires a distinct, unambiguous reopen capability %#', async ({ operations }) => {
        request.mockResolvedValueOnce(tasks([finished])).mockResolvedValueOnce(meta(operations));
        render();
        await visible('Raport');
        expect(root.textContent).not.toContain(again);
        expect(root.textContent).not.toContain(action);
      });

    it('only reopens a completed task and keeps page two under Completed', async () => {
      const rows = [finished, { ...finished, id: id.slice(0, -1) + '2', kind: 'Note' },
        { ...finished, id: id.slice(0, -1) + '3', status: 'Cancelled' }];
      request.mockResolvedValueOnce(page()).mockResolvedValueOnce(tasks(rows)).mockResolvedValueOnce(meta([reopen]))
        .mockResolvedValueOnce(tasks(rows, 2)).mockResolvedValueOnce(meta([reopen]))
        .mockResolvedValueOnce(Response.json({ ...task, version: 5, completedAt: null }))
        .mockResolvedValueOnce(Response.json({ page: 2, pageSize: 20, totalCount: 20, items: [] }));
      render();
      await visible('Telefon');
      select(1, 'Completed');
      await visible(again);
      click('Następna');
      await visible('Strona 2');
      await visible(again);
      expect(root.querySelectorAll('[aria-label^="Otwórz ponownie"]')).toHaveLength(1);
      click(again);
      click(again);
      await visible('Ponownie otwarto zadanie');
      await visible('Strona 2');
      expect(request.mock.calls[5][0]).toBe('http://127.0.0.1:4200/api/activities/' + id + '/reopen');
      expect(request.mock.calls[5][1]).toMatchObject({ method: 'POST', body: '{"expectedVersion":4}' });
      expect(request.mock.calls[6][0]).toContain('?page=2&pageSize=20&status=Completed');
      expect(request).toHaveBeenCalledTimes(7);
    });

    it('requires explicit review if the completion stamp is not cleared', async () => {
      request.mockResolvedValueOnce(tasks([finished])).mockResolvedValueOnce(meta([reopen]))
        .mockResolvedValueOnce(Response.json({ ...task, version: 5, completedAt: '2030-01-01T00:00:00Z' }));
      render();
      await visible(again);
      click(again);
      await visible('Nie udało się potwierdzić ponownego otwarcia');
      expect(root.textContent).not.toContain(again);
      expect(request).toHaveBeenCalledTimes(3);
    });

    async function start() {
      request.mockResolvedValueOnce(tasks()).mockResolvedValueOnce(meta());
      render();
      await visible(action);
    }

    it('requires an eligible row and a positive safe version', async () => {
      const invalid = [{ kind: 'Note' }, { kind: 'Call' }, { kind: 'Meeting' }, { kind: 'Meeting', status: 'Completed' },
        { status: 'Cancelled' }, { version: undefined }, { version: -1 }, { version: 0 }, { version: 1.5 },
        { version: Number.MAX_SAFE_INTEGER + 1 }, { id: '../x' }, { id: '00000000-0000-0000-0000-000000000000' }];
      request.mockResolvedValueOnce(tasks(invalid.map((value, index) => ({
        ...task, id: id.slice(0, -2) + String(index).padStart(2, '0'), ...value,
      }))));
      render();
      await visible('Raport');
      expect(root.textContent).not.toContain(action);
      expect(request).toHaveBeenCalledTimes(1);
    });

    it.each([[], [operation, operation], [{ ...operation, isGranted: false }], [{ ...operation, route: '/other' }],
      [{ ...operation, httpMethod: 'PUT' }], [{ ...operation, constraints: [] }], [{ ...operation, transitions: [] }],
      [{ ...operation, requiredPermissions: ['activities.create'] }]].map(operations => ({ operations })))(
      'fails closed for missing, denied or ambiguous metadata %#', async ({ operations }) => {
        request.mockResolvedValueOnce(tasks()).mockResolvedValueOnce(meta(operations));
        render();
        await visible('Raport');
        expect(request.mock.calls[1][0]).toMatch(/activities\.activity\/operations$/);
        expect(root.textContent).not.toContain(action);
      });

    it('submits once and refreshes the same filtered page even when the task disappears', async () => {
      request.mockResolvedValueOnce(empty()).mockResolvedValueOnce(page()).mockResolvedValueOnce(tasks()).mockResolvedValueOnce(meta())
        .mockResolvedValueOnce(tasks([{ ...task, status: 'InProgress' }], 2)).mockResolvedValueOnce(meta())
        .mockResolvedValueOnce(completed())
        .mockResolvedValueOnce(Response.json({ page: 2, pageSize: 20, totalCount: 20, items: [] }));
      render();
      await visible('Brak aktywności');
      type('input[type="search"]', ' Raport ');
      click('Szukaj');
      await visible('Telefon');
      select(1, 'InProgress');
      await visible(action);
      click('Następna');
      await visible('Strona 2');
      await visible(action);
      click(action);
      click(action);
      await visible('Oznaczono zadanie jako ukończone');
      await visible('Strona 2');
      expect(root.textContent).not.toContain('Raport');
      expect(request).toHaveBeenCalledTimes(8);
      const [url, init] = request.mock.calls[6];
      expect(url).toBe('http://127.0.0.1:4200/api/activities/' + id + '/complete');
      expect(init.method).toBe('POST');
      expect(JSON.parse(init.body)).toEqual({ expectedVersion: 4 });
      expectSearch(7, { page: 2, status: 'InProgress', search: 'Raport' });
    });

    it.each([[401, 'Sesja wygasła'], [403, 'Brak uprawnień'], [404, 'Nie znaleziono'],
      [409, 'Konflikt'], [200, 'potwierdzić'], [0, 'potwierdzić']] as const)(
      'never retries or falls back on %i', async (status, message) => {
        await start();
        if (status) request.mockResolvedValueOnce(Response.json({}, { status }));
        else request.mockRejectedValueOnce(new Error('offline'));
        click(action);
        await visible(message);
        expect(root.textContent).not.toContain(action);
        expect(root.textContent).not.toContain('Raport');
        expect(request).toHaveBeenCalledTimes(3);
        if (status === 409) {
          request.mockResolvedValueOnce(empty());
          click('Odśwież');
          await visible('Brak aktywności');
          expect(request.mock.calls[3][1].method).toBeUndefined();
        }
      });

    it('aborts on identity change without refreshing or reporting success in the new tenant', async () => {
      await start();
      let finish!: (response: Response) => void;
      request.mockReturnValueOnce(new Promise<Response>(done => { finish = done; })).mockResolvedValueOnce(empty());
      click(action);
      await visible('Oznaczanie zadania');
      click('Otwórz');
      expect(request).toHaveBeenCalledTimes(3);
      client.tokenParsed.tenant_id = 'second';
      client.onAuthRefreshSuccess();
      await visible('Brak aktywności');
      expect(request.mock.calls[2][1].signal.aborted).toBe(true);
      finish(completed());
      await new Promise(done => setTimeout(done, 0));
      expect(root.textContent).not.toContain('Oznaczono');
      expect(request).toHaveBeenCalledTimes(4);
    });
  });

  function type(selector: string, value: string) {
    const field = root.querySelector<HTMLInputElement>(selector)!;
    field.value = value;
    field.dispatchEvent(new Event('input'));
  }

  const day = 'input[type=date]';
  describe('Activity detail', () => {
    const note = { ...row, id, kind: 'Note', subject: 'Plan' };
    const notes = (page = 1) => Response.json({ items: [note], page, pageSize: 20, totalCount: 21 });
    const description = '<img src="private" onerror="alert(1)">\nDrugi wiersz';
    const detail = () => Response.json({
      ...note, description, customerId: 'hidden-link', contactId: 'hidden-target', customFields: { secret: 'hidden-field' },
      startsAt: '2030-01-01T10:00:00Z', endsAt: '2030-01-01T10:30:00Z', completedAt: null,
    });

    async function start() {
      request.mockResolvedValueOnce(notes());
      render();
      await visible('Plan');
    }

    it('reads plain text by ID and reloads page two with all filters intact', async () => {
      await start();
      request.mockResolvedValueOnce(notes()).mockResolvedValueOnce(notes()).mockResolvedValueOnce(notes())
        .mockResolvedValueOnce(notes(2)).mockResolvedValueOnce(detail()).mockResolvedValueOnce(new Response(null, { status: 403 }))
        .mockResolvedValueOnce(notes(2));
      select(0, 'Note');
      select(1, 'Planned');
      type(day, '2030-01-02');
      await visible('Strona 1');
      click('Następna');
      await visible('Strona 2');
      click('Otwórz');
      await visible(description);
      expect(root.querySelector('img, a, li')).toBeNull();
      expect(root.textContent).not.toContain('hidden-');
      expect(root.querySelector('h2')?.textContent).toBe('Plan');
      expect(root.querySelectorAll('time')).toHaveLength(3);
      expect(root.textContent).toContain('23:15 UTC');
      expect(request.mock.calls[5][0]).toBe('http://127.0.0.1:4200/api/activities/' + id);
      expect(root.textContent).not.toContain('Edytuj aktywność');
      click('Wróć do aktywności');
      await visible('Strona 2');
      expect(root.textContent).not.toContain(description);
      expect(request.mock.calls[7][0]).toBe(request.mock.calls[4][0]);
      expect(Object.fromEntries(new URL(request.mock.calls[7][0]).searchParams)).toEqual({
        page: '2', pageSize: '20', kind: 'Note', status: 'Planned', dueBefore: '2030-01-02T23:59:59.999999Z',
      });
      expect(request).toHaveBeenCalledTimes(8);
    });

    const dueAt = '2024-10-27T02:15:43.123456+01:00';
    const original = { ...note, description: 'a\r\nb', dueAt, version: 9 };
    const editMeta = () => Response.json({ entityType: 'activities.activity', scope: 'entity', operations: [{
      key: 'update-basic-details', isGranted: true, httpMethod: 'PUT', route: '/api/activities/{id}/basic-details',
      requiredPermissions: ['activities.update'], expectedVersionLocation: 'body.expectedVersion',
      allowedRecordStatuses: ['Planned'],
    }] });
    async function edit() {
      vi.stubEnv('TZ', 'Europe/Warsaw');
      await start();
      request.mockResolvedValueOnce(Response.json(original)).mockResolvedValueOnce(editMeta());
      click('Otwórz');
      await visible('Edytuj aktywność');
      click('Edytuj aktywność');
      await visible('Zapisz zmiany');
      type('app-activity-edit input', 'Szkic');
    }

    it('preserves the second DST occurrence, microseconds, CRLF and detail version until explicitly changed', async () => {
      await edit();
      const deadline = 'app-activity-edit input[type=datetime-local]';
      expect(root.querySelector<HTMLInputElement>(deadline)?.value).toBe('2024-10-27T02:15');
      request.mockResolvedValueOnce(new Response(null, { status: 400 }))
        .mockResolvedValueOnce(new Response(null, { status: 409 }));
      click('Zapisz zmiany');
      click('Zapisz zmiany');
      await visible('Sprawdź temat');
      const expected = { subject: 'Szkic', description: original.description, expectedVersion: 9, dueAt };
      expect(request.mock.calls[3][0]).toBe('http://127.0.0.1:4200/api/activities/' + id + '/basic-details');
      expect(request.mock.calls[3][1].method).toBe('PUT');
      expect(JSON.parse(request.mock.calls[3][1].body)).toEqual(expected);
      type(deadline, '2024-03-31T02:30');
      click('Zapisz zmiany');
      await visible('Podaj poprawny termin');
      expect(request).toHaveBeenCalledTimes(4);
      type(deadline, '2024-10-27T02:30');
      type('app-activity-edit textarea', '');
      click('Zapisz zmiany');
      await visible('Konflikt wersji');
      expect(JSON.parse(request.mock.calls[4][1].body)).toEqual({
        ...expected, description: null, dueAt: '2024-10-27T00:30:00.000Z',
      });
      expect(root.textContent).not.toContain('Zapisz zmiany');
      expect(root.querySelector<HTMLInputElement>('app-activity-edit input')?.value).toBe('Szkic');
    });

    it.each(['identity', '401'])('removes the editor on %s during save', async reason => {
      await edit();
      if (reason === '401') request.mockResolvedValueOnce(new Response(null, { status: 401 }));
      else request.mockReturnValueOnce(new Promise(() => {})).mockResolvedValueOnce(empty());
      click('Zapisz zmiany');
      if (reason === 'identity') {
        await visible('Zapisywanie');
        client.tokenParsed.tenant_id = 'second';
        client.onAuthRefreshSuccess();
        await visible('Brak aktywności');
      } else await visible('Sesja wygasła');
      expect(request.mock.calls[3][1].signal.aborted).toBe(true);
      expect(root.querySelector('app-activity-edit')).toBeNull();
    });

    it('does not open malformed IDs or send them to the API', async () => {
      request.mockResolvedValueOnce(page());
      render();
      await visible('Telefon');
      expect(root.textContent).not.toContain('Otwórz');
      expect(() => TestBed.inject(Session).activity('../customers', new AbortController().signal)).toThrow();
      expect(request).toHaveBeenCalledTimes(1);
    });

    it.each([[401, 'Sesja wygasła'], [403, 'Brak uprawnień'], [404, 'Aktywność jest niedostępna'],
      [200, 'Aktywność jest niedostępna']] as const)('clears the list without fallback on %i or mismatched ID', async (status, text) => {
        await start();
        request.mockResolvedValueOnce(Response.json({ ...note, id: 'other', description }, { status }));
        click('Otwórz');
        await visible(text);
        expect(root.querySelector('li, h2')).toBeNull();
        expect(root.textContent).not.toContain(description);
        expect(request).toHaveBeenCalledTimes(2);
      });

    it.each(['back', 'identity'])('discards late JSON after %s', async action => {
      await start();
      let finish!: (result: unknown) => void;
      const json = vi.fn(() => new Promise(done => { finish = done; }));
      request.mockResolvedValueOnce({ status: 200, json }).mockResolvedValueOnce(empty());
      click('Otwórz');
      await vi.waitFor(() => expect(json).toHaveBeenCalled());
      if (action === 'back') click('Wróć do aktywności');
      else {
        client.tokenParsed.tenant_id = 'second';
        client.onAuthRefreshSuccess();
      }
      await visible('Brak aktywności');
      expect(request.mock.calls[1][1].signal.aborted).toBe(true);
      finish(await detail().json());
      await new Promise(done => setTimeout(done, 0));
      expect(root.textContent).not.toContain(description);
      expect(root.querySelector('h2')).toBeNull();
    });

    it('blocks opening while creating an activity', async () => {
      await start();
      click('Dodaj aktywność');
      await visible('Zapisz aktywność');
      type('form input', 'Szkic');
      request.mockReturnValueOnce(new Promise(() => {}));
      click('Zapisz aktywność');
      await visible('Zapisywanie');
      click('Otwórz');
      expect(request).toHaveBeenCalledTimes(2);
    });
  });

  const search = 'input[type="search"]';
  function expectSearch(index: number, filters: object) {
    const [url, init] = request.mock.calls[index];
    expect(url).toBe('http://127.0.0.1:4200/api/activities/search');
    expect(init).toMatchObject({ method: 'POST', headers: { 'Content-Type': 'application/json' } });
    expect(JSON.parse(init.body)).toEqual({ page: 1, pageSize: 20, ...filters });
  }

  it.each([404, 405, 500, 200])('never falls back after an unavailable or invalid search (%i)', async status => {
    request.mockResolvedValueOnce(page()).mockResolvedValueOnce(status === 200
      ? Response.json({ page: 2, pageSize: 20, totalCount: 1, items: [row] })
      : new Response(null, { status }));
    render();
    await visible('Telefon');
    type(search, 'fragment');
    click('Szukaj');
    await visible(status === 404 || status === 405 ? 'Wyszukiwanie aktywności jest niedostępne' : 'Nie udało się pobrać');
    expectSearch(1, { search: 'fragment' });
    expect(request).toHaveBeenCalledTimes(2);
    expect(root.querySelector('li')).toBeNull();
  });

  it('applies only on submit, validates before trimming and ignores a late response after clearing', async () => {
    let finish!: (response: Response) => void;
    request.mockResolvedValueOnce(page())
      .mockResolvedValueOnce(Response.json({ page: 2, pageSize: 20, totalCount: 21, items: [row] }))
      .mockReturnValueOnce(new Promise<Response>(resolve => finish = resolve)).mockResolvedValueOnce(empty());
    render();
    await visible('Telefon');
    click('Następna');
    await visible('Strona 2');
    const term = 'Łódź &+%_'.padEnd(200, 'a');
    type(search, term + ' ');
    await visible('Skróć frazę');
    click('Szukaj');
    type(search, term);
    await visible('czeka na zatwierdzenie');
    expect(request).toHaveBeenCalledTimes(2);
    click('Szukaj');
    await vi.waitFor(() => expect(request).toHaveBeenCalledTimes(3));
    expectSearch(2, { search: term });
    click('Wyczyść frazę');
    await visible('Brak aktywności');
    expect(request.mock.calls[3][0]).toMatch(/activities[?]page=1&pageSize=20$/);
    expect(request.mock.calls[2][1].signal.aborted).toBe(true);
    finish(page());
    await new Promise(resolve => setTimeout(resolve, 0));
    expect(root.querySelector<HTMLInputElement>(search)?.value).toBe('');
    expect(root.textContent).not.toContain('Telefon');
  });

  it('validates calendar dates without normalizing impossible days', () => {
    expect(validUtcDay('2024-02-29')).toBe(true);
    for (const value of ['0000-01-01', '2025-02-29', '2024-04-31', '2023-13-01', '2024-01-01T00:00Z']) {
      expect(validUtcDay(value)).toBe(false);
    }
  });

  it('uses the last UTC microsecond on a DST change, resets page and omits a cleared date', async () => {
    vi.stubEnv('TZ', 'America/New_York');
    expect(new Date('2024-03-10T12:00:00Z').getTimezoneOffset()).not.toBe(0);
    request.mockResolvedValueOnce(page())
      .mockResolvedValueOnce(Response.json({ page: 2, pageSize: 20, totalCount: 21, items: [row] }))
      .mockResolvedValueOnce(page()).mockResolvedValueOnce(empty());
    render();
    await visible('Telefon');
    click('Następna');
    await visible('Strona 2');
    type(day, '2024-03-10');
    await visible('Strona 1');
    expect(Object.fromEntries(new URL(request.mock.calls[2][0]).searchParams)).toEqual({
      page: '1', pageSize: '20', dueBefore: '2024-03-10T23:59:59.999999Z',
    });
    type(day, '');
    await visible('Brak aktywności');
    expect(request.mock.calls[3][0]).toMatch(/activities\?page=1&pageSize=20$/);
  });

  it('ignores late date results and removes the cutoff when switching tenants', async () => {
    let finish!: (response: Response) => void;
    request.mockResolvedValueOnce(page()).mockReturnValueOnce(new Promise<Response>(done => { finish = done; }))
      .mockResolvedValueOnce(empty()).mockResolvedValueOnce(page());
    render();
    await visible('Telefon');
    type(day, '2030-01-01');
    type(day, '2029-01-01');
    await visible('Brak aktywności');
    expect(request.mock.calls[1][1].signal.aborted).toBe(true);
    finish(page());
    await new Promise(done => setTimeout(done, 0));
    expect(root.textContent).not.toContain('Telefon');
    client.tokenParsed.tenant_id = 'second';
    client.onAuthRefreshSuccess();
    await visible('Telefon');
    expect(root.querySelector<HTMLInputElement>(day)?.value).toBe('');
    expect(request.mock.calls[3][0]).not.toContain('dueBefore');
  });

  it('keeps the date after creation and explains why a task without a deadline is hidden', async () => {
    request.mockResolvedValueOnce(page()).mockResolvedValueOnce(empty()).mockResolvedValueOnce(created())
      .mockResolvedValueOnce(empty()).mockResolvedValueOnce(page());
    render();
    await visible('Telefon');
    type(day, '2028-02-29');
    await visible('Brak aktywności');
    click('Dodaj aktywność');
    await visible('Zapisz aktywność');
    type('form input', 'Szkic');
    select(0, 'Task');
    click('Zapisz aktywność');
    await visible('Wybrane filtry ukrywają');
    expect(new URL(request.mock.calls[3][0]).searchParams.get('dueBefore')).toBe('2028-02-29T23:59:59.999999Z');
    type(day, '');
    await visible('Telefon');
    expect(root.textContent).not.toContain('Wybrane filtry ukrywają');
  });

  async function draft() {
    request.mockResolvedValueOnce(page());
    render();
    await visible('Telefon');
    click('Dodaj aktywność');
    await visible('bez klienta i kontaktu');
    type('input', ' Szkic ');
    select(0, 'Task');
  }

  it('rejects invalid kinds/statuses and omits injected links and custom fields', async () => {
    const session = TestBed.inject(Session);
    const signal = new AbortController().signal;
    for (const invalid of [{ kind: 'Call' }, { kind: 'Meeting' }, { status: 'Completed' }]) {
      await expect(session.createActivity({ type: 'global' }, { ...input, ...invalid } as typeof input, signal)).rejects.toThrow();
    }
    const extra = { ...input, customerId: id, contactId: id, tenantId: id, customFields: { x: 1 } };
    request.mockResolvedValueOnce(created());
    await session.createActivity({ type: 'global' }, extra, signal);
    expect(request).toHaveBeenCalledTimes(1);
    expect(JSON.parse(request.mock.calls[0][1].body)).toEqual(input);
  });

  it('validates a task, converts local time and refreshes page one under the active filters', async () => {
    request.mockResolvedValueOnce(page()).mockResolvedValueOnce(page())
      .mockResolvedValueOnce(Response.json({ page: 2, pageSize: 20, totalCount: 21, items: [row] }))
      .mockResolvedValueOnce(created()).mockResolvedValueOnce(page()).mockResolvedValueOnce(empty());
    render();
    await visible('Telefon');
    select(0, 'Call');
    await vi.waitFor(() => expect(request).toHaveBeenCalledTimes(2));
    await visible('Telefon');
    click('Następna');
    await visible('Strona 2');
    click('Dodaj aktywność');
    await visible('Zapisz aktywność');
    type('input', '  ');
    click('Zapisz aktywność');
    await visible('Podaj temat');
    type('input', 'Szkic');
    type('input[type=datetime-local]', '2030-06-01T12:30');
    select(0, 'Task');
    click('Zapisz aktywność');
    click('Zapisz aktywność');
    await visible('Wybrane filtry ukrywają');
    await visible('Strona 1');
    const [url, init] = request.mock.calls[3];
    expect(url).toBe('http://127.0.0.1:4200/api/activities');
    expect(init.method).toBe('POST');
    expect(JSON.parse(init.body)).toEqual({ ...input, dueAt: new Date(2030, 5, 1, 12, 30).toISOString() });
    expect(request.mock.calls[4][0]).toContain('?page=1&pageSize=20&kind=Call');
    select(0, '');
    await visible('Brak aktywności');
    expect(root.textContent).not.toContain('Wybrane filtry ukrywają');
    expect(request).toHaveBeenCalledTimes(6);
  });

  it.each([400, 403, 201, 0])('keeps the draft without retry after error or incomplete response %i', async status => {
    await draft();
    if (status) request.mockResolvedValueOnce(Response.json({ errors: { CustomFields: ['required'] } }, { status }));
    else request.mockRejectedValueOnce(new Error('offline'));
    click('Zapisz aktywność');
    await visible(status === 400 ? 'Firma wymaga' : status === 403 ? 'Brak uprawnień' : 'potwierdzić');
    expect(root.querySelector('input')?.value).toBe(' Szkic ');
    expect(request).toHaveBeenCalledTimes(2);
  });

  it('clears the draft on POST 401', async () => {
    await draft();
    request.mockResolvedValueOnce(new Response(null, { status: 401 }));
    click('Zapisz aktywność');
    await visible('Sesja wygasła');
    expect(root.querySelector('app-activity-form form')).toBeNull();
  });

  it('aborts pending creation and ignores a late 201 after an identity change', async () => {
    await draft();
    let finish!: (response: Response) => void;
    request.mockReturnValueOnce(new Promise<Response>(done => { finish = done; })).mockResolvedValueOnce(empty());
    click('Zapisz aktywność');
    await visible('Zapisywanie');
    client.tokenParsed.tenant_id = 'second';
    client.onAuthRefreshSuccess();
    await visible('Brak aktywności');
    expect(request.mock.calls[1][1].signal.aborted).toBe(true);
    finish(created());
    await new Promise(done => setTimeout(done, 0));
    expect(root.querySelector('app-activity-form form')).toBeNull();
    expect(root.textContent).not.toContain('Zapisano aktywność');
    expect(request).toHaveBeenCalledTimes(3);
  });

  it('keeps only list fields and never resolves related records', async () => {
    request.mockResolvedValueOnce(page()).mockResolvedValueOnce(page());
    const data = await TestBed.inject(Session).allActivities(1, { kind: '', status: '', dueDay: '', search: '' }, new AbortController().signal);
    expect(data).toEqual({ page: 1, pageSize: 20, totalCount: 21, items: [row] });
    render();
    await visible('Telefon');
    expect(root.querySelector('time')?.textContent).toContain('23:15 UTC');
    expect(root.innerHTML).not.toContain('private-');
    expect(root.querySelector('app-activity-form form')).toBeNull();
    expect(root.textContent).toContain('Dodaj aktywność');
    expect(request.mock.calls.map(([url]) => url)).toEqual(Array(2).fill(
      'http://127.0.0.1:4200/api/activities?page=1&pageSize=20'));
  });

  it('aborts on filter change, ignores a late 401 and resets both filters on tenant change', async () => {
    let finish!: (value: Response) => void;
    request.mockResolvedValueOnce(page()).mockReturnValueOnce(new Promise<Response>(done => { finish = done; }))
      .mockResolvedValueOnce(page()).mockResolvedValueOnce(page()).mockResolvedValueOnce(empty());
    render();
    await visible('Telefon');
    click('Następna');
    await visible('Pobieranie aktywności');
    select(0, 'Call');
    await visible('Telefon');
    expect(request.mock.calls[1][1].signal.aborted).toBe(true);
    finish(new Response(null, { status: 401 }));
    select(1, 'Planned');
    await vi.waitFor(() => expect(request).toHaveBeenCalledTimes(4));
    expect(request.mock.calls[3][0]).toContain('?page=1&pageSize=20&kind=Call&status=Planned');
    type(search, 'prywatna fraza');
    client.tokenParsed.tenant_id = 'second';
    client.onAuthRefreshSuccess();
    await visible('Brak aktywności');
    expect(root.querySelector<HTMLInputElement>(search)?.value).toBe('');
    expect(request.mock.calls[4][0]).toMatch(/activities\?page=1&pageSize=20$/);
    expect([...root.querySelectorAll('select')].map(item => item.value)).toEqual(['', '']);
    expect(root.textContent).not.toContain('Telefon');
  });

  it.each([401, 403])('clears rows and phrase after %i on search', async status => {
    request.mockResolvedValueOnce(page()).mockResolvedValueOnce(new Response(null, { status }));
    render();
    await visible('Telefon');
    type(search, 'Telefon');
    click('Szukaj');
    await visible(status === 401 ? 'Sesja wygasła' : 'Brak uprawnień do odczytu aktywności');
    expectSearch(1, { search: 'Telefon' });
    expect(root.querySelector<HTMLInputElement>(search)?.value ?? '').toBe('');
    if (status === 403) {
      request.mockResolvedValueOnce(empty());
      click('Odśwież');
      await visible('Brak aktywności');
      expect(request.mock.calls[2][0]).not.toContain('search=');
    }
    expect(root.querySelector('li')).toBeNull();
  });
});
