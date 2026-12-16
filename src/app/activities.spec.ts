import { TestBed } from '@angular/core/testing';
import { vi } from 'vitest';
import { Activities } from './activities';
import { IDENTITY, Session } from './session';

describe('Activities directory', () => {
  const request = vi.fn();
  const client = {
    token: 'test', init: async () => true, isTokenExpired: () => false, clearToken: vi.fn(),
    tokenParsed: { sub: 'reader', tenant_id: 'first' }, onAuthRefreshSuccess: () => {},
  };
  const row = { id: 'a', subject: 'Telefon', kind: 'Call', status: 'Planned', dueAt: '2030-01-02T01:15:00+02:00' };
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
  afterEach(() => { vi.unstubAllGlobals(); });

  function render() {
    const fixture = TestBed.createComponent(Activities);
    root = fixture.nativeElement;
    fixture.detectChanges();
  }

  const id = '10000000-0000-4000-8000-000000000001';
  const input = { subject: 'Szkic', kind: 'Task', status: 'Planned', description: null, dueAt: null } as const;
  const created = () => Response.json({ ...input, id, customerId: null, contactId: null }, { status: 201 });

  function type(selector: string, value: string) {
    const field = root.querySelector<HTMLInputElement>(selector)!;
    field.value = value;
    field.dispatchEvent(new Event('input'));
  }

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
      await expect(session.createStandaloneActivity({ ...input, ...invalid } as typeof input, signal)).rejects.toThrow();
    }
    const extra = { ...input, customerId: id, contactId: id, tenantId: id, customFields: { x: 1 } };
    request.mockResolvedValueOnce(created());
    await session.createStandaloneActivity(extra, signal);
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
    expect(root.querySelector('form')).toBeNull();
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
    expect(root.querySelector('form')).toBeNull();
    expect(root.textContent).not.toContain('Zapisano aktywność');
    expect(request).toHaveBeenCalledTimes(3);
  });

  it('keeps only list fields and never resolves related records', async () => {
    request.mockResolvedValueOnce(page()).mockResolvedValueOnce(page());
    const data = await TestBed.inject(Session).allActivities(1, '', '', new AbortController().signal);
    expect(data).toEqual({ page: 1, pageSize: 20, totalCount: 21, items: [row] });
    render();
    await visible('Telefon');
    expect(root.querySelector('time')?.textContent).toContain('23:15 UTC');
    expect(root.innerHTML).not.toContain('private-');
    expect(root.querySelector('form')).toBeNull();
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
    client.tokenParsed.tenant_id = 'second';
    client.onAuthRefreshSuccess();
    await visible('Brak aktywności');
    expect(request.mock.calls[4][0]).toMatch(/activities\?page=1&pageSize=20$/);
    expect([...root.querySelectorAll('select')].map(item => item.value)).toEqual(['', '']);
    expect(root.textContent).not.toContain('Telefon');
  });

  it.each([401, 403])('clears rows after %i on refresh', async status => {
    request.mockResolvedValueOnce(page()).mockResolvedValueOnce(new Response(null, { status }));
    render();
    await visible('Telefon');
    click('Odśwież');
    await visible(status === 401 ? 'Sesja wygasła' : 'Brak uprawnień do odczytu aktywności');
    expect(root.querySelector('li')).toBeNull();
  });
});
