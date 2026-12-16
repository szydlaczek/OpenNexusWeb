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

  it('keeps only list fields and never resolves related records', async () => {
    request.mockResolvedValueOnce(page()).mockResolvedValueOnce(page());
    const data = await TestBed.inject(Session).allActivities(1, '', '', new AbortController().signal);
    expect(data).toEqual({ page: 1, pageSize: 20, totalCount: 21, items: [row] });
    render();
    await visible('Telefon');
    expect(root.querySelector('time')?.textContent).toContain('23:15 UTC');
    expect(root.innerHTML).not.toContain('private-');
    expect(root.querySelector('form')).toBeNull();
    expect(root.textContent).not.toContain('Dodaj');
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
