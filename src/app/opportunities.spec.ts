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
  afterEach(() => { vi.unstubAllGlobals(); });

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
