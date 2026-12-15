import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { vi } from 'vitest';
import { NameSearch } from './name-search';
import { IDENTITY, Session } from './session';

describe('Name search', () => {
  const request = vi.fn();
  const client = {
    token: 'test', init: async () => true, isTokenExpired: () => false, clearToken: vi.fn(),
    tokenParsed: { sub: 'reader', tenant_id: 'first' }, onAuthRefreshSuccess: () => {},
  };
  const hit = { kind: 'Contact', id: '10000000-0000-0000-0000-000000000001', label: 'Anna Test' };
  const result = () => Response.json({ items: [hit], nextCursor: 'opaque+/=' });
  let root: HTMLElement;
  const input = () => root.querySelector('input')!;
  const button = (label: string) => [...root.querySelectorAll('button')]
    .find(item => item.textContent.trim() === label);
  const visible = (text: string) => vi.waitFor(() => expect(root.textContent).toContain(text));
  function type(value: string) {
    input().value = value;
    input().dispatchEvent(new Event('input'));
    TestBed.tick();
  }
  function search(term = 'Anna') {
    type(term);
    button('Szukaj')!.click();
  }

  beforeEach(async () => {
    client.tokenParsed.tenant_id = 'first';
    vi.stubGlobal('fetch', request.mockReset());
    TestBed.configureTestingModule({ providers: [provideRouter([]), { provide: IDENTITY, useValue: client }] });
    await TestBed.inject(Session).initialize();
    const fixture = TestBed.createComponent(NameSearch);
    root = fixture.nativeElement;
    fixture.detectChanges();
  });
  afterEach(() => { vi.unstubAllGlobals(); });

  it('bounds a trimmed literal term and keeps the cursor and term in JSON only', async () => {
    search(' Ł ');
    search('a'.repeat(101));
    expect(request).not.toHaveBeenCalled();
    request.mockResolvedValueOnce(result()).mockResolvedValueOnce(new Response(null, { status: 400 }))
      .mockResolvedValueOnce(Response.json({ items: [], nextCursor: null }));
    search('  Łódź %_  ');
    await visible(hit.label);
    button('Następna strona')!.click();
    await visible('Wyszukaj ponownie');
    expect(root.textContent).not.toContain(hit.label);
    expect(button('Następna strona')).toBeUndefined();
    button('Szukaj')!.click();
    await visible('Brak wyników');
    expect(request).toHaveBeenCalledTimes(3);
    for (const [index, [url, init]] of request.mock.calls.entries()) {
      expect(url).toBe('http://127.0.0.1:4200/api/search');
      expect(init).toMatchObject({ method: 'POST', cache: 'no-store', redirect: 'error', mode: 'same-origin' });
      expect(JSON.parse(init.body)).toEqual({ term: 'Łódź %_', limit: 20, cursor: index === 1 ? 'opaque+/=' : null });
    }
  });

  it('aborts on input and ignores late JSON even if the transport ignores cancellation', async () => {
    let resolve!: (value: unknown) => void;
    const late = new Promise(done => { resolve = done; });
    const json = vi.fn(() => late);
    request.mockResolvedValueOnce({ ok: true, json })
      .mockResolvedValueOnce(Response.json({ items: [], nextCursor: null }));
    search();
    await visible('Wczytywanie');
    await vi.waitFor(() => expect(json).toHaveBeenCalled());
    search('Nowa');
    expect(request.mock.calls[0][1].signal.aborted).toBe(true);
    await visible('Brak wyników');
    resolve({ items: [hit], nextCursor: 'old' });
    await late;
    TestBed.tick();
    expect(root.textContent).not.toContain(hit.label);
    expect(button('Następna strona')).toBeUndefined();
  });

  it('forgets the term, hits and cursor on a new tenant context', async () => {
    request.mockResolvedValueOnce(result()).mockResolvedValueOnce(result());
    search();
    await visible(hit.label);
    client.tokenParsed.tenant_id = 'second';
    client.onAuthRefreshSuccess();
    TestBed.tick();
    expect(input().value).toBe('');
    expect(root.textContent).not.toContain(hit.label);
    expect(button('Następna strona')).toBeUndefined();
    search();
    await visible(hit.label);
    expect(JSON.parse(request.mock.calls[1][1].body).cursor).toBeNull();
  });

  it.each([[401, 'Sesja wygasła'], [403, 'Brak uprawnień'], [404, 'Nie znaleziono'], [504, 'Nie udało się']] as const)(
    'drops stale results on detail failure %i', async (status, message) => {
      request.mockResolvedValueOnce(result()).mockResolvedValueOnce(new Response(null, { status }));
      search();
      await visible(hit.label);
      button('Otwórz')!.click();
      await visible(message);
      expect(request.mock.calls[1][0]).toBe('http://127.0.0.1:4200/api/contacts/' + hit.id);
      expect(root.textContent).not.toContain(hit.label);
      expect(button('Następna strona')).toBeUndefined();
      if (status === 401) expect(input()).toBeNull();
      if (status === 403) expect(input().value).toBe('');
    });
});
