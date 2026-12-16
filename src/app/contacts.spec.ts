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

  it('opens an unlinked contact read-only and re-fetches the same page without customer requests', async () => {
    request.mockResolvedValueOnce(list()).mockResolvedValueOnce(list(2))
      .mockResolvedValueOnce(Response.json(contact)).mockResolvedValueOnce(list(2));
    start();
    await visible('Strona 1');
    click('Następna');
    await visible('Strona 2');
    click('Otwórz');
    await visible('Kontakt — Iga Test');
    expect(root.textContent).not.toContain('Edytuj');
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
