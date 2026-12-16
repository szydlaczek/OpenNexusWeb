import { provideRouter } from '@angular/router';
import { TestBed } from '@angular/core/testing';
import { vi } from 'vitest';
import { Pipelines } from './pipelines';
import { IDENTITY, Session } from './session';

describe('Sales pipelines', () => {
  const request = vi.fn();
  const client = {
    token: 'test', init: async () => true, isTokenExpired: () => false, clearToken: vi.fn(),
    tokenParsed: { sub: 'reader', tenant_id: 'first' }, onAuthRefreshSuccess: () => {},
  };
  const row = { id: 'private-id', name: 'Eksport', isActive: true, version: 1001,
    stages: [{ id: 'private-stage', name: 'Zapytanie', probability: 37 }, { name: '<b>Analiza</b>' }] };
  const page = (page = 1, items: object[] = [row], totalCount = 21) =>
    Response.json({ page, pageSize: 20, totalCount, items });
  let root: HTMLElement;
  const visible = (text: string) => vi.waitFor(() => expect(root.textContent).toContain(text));
  const click = (text: string) => [...root.querySelectorAll('button')]
    .find(button => button.textContent.trim() === text)!.click();

  beforeEach(async () => {
    client.tokenParsed.tenant_id = 'first';
    vi.stubGlobal('fetch', request.mockReset());
    TestBed.configureTestingModule({ providers: [provideRouter([]), { provide: IDENTITY, useValue: client }] });
    await TestBed.inject(Session).initialize();
  });
  afterEach(() => { vi.unstubAllGlobals(); });

  function render() {
    const fixture = TestBed.createComponent(Pipelines);
    root = fixture.nativeElement;
    fixture.detectChanges();
    return fixture;
  }

  const id = 'd112df38-a702-4631-9e7e-b7ac14f46c31';
  const selected = () => page(1, [{ ...row, id }]);
  const scoped = 'http://127.0.0.1:4200/api/sales/opportunities?page=1&pageSize=20&pipelineId=' + id;

  it('never opens invalid pipeline IDs or passes them as an empty scope', async () => {
    request.mockResolvedValueOnce(page(1, [row, { ...row, id: null }, { ...row, id: '00000000-0000-0000-0000-000000000000' }]));
    render();
    await visible('Eksport');
    expect(root.querySelector('li button')).toBeNull();
    await expect(TestBed.inject(Session).opportunities(1, '', new AbortController().signal, '')).rejects.toThrow();
    expect(request).toHaveBeenCalledTimes(1);
  });

  it('keeps the scope on denial and rejects results from a different pipeline', async () => {
    request.mockResolvedValueOnce(selected()).mockResolvedValueOnce(new Response(null, { status: 403 }))
      .mockResolvedValueOnce(page(1, [{ title: 'Wrong', status: 'Open', pipelineId: 'other' }]));
    render();
    await visible('Eksport');
    click('Pokaż szanse');
    await visible('Brak uprawnień do odczytu szans');
    expect(root.textContent).not.toMatch(/Eksport|Zapytanie/);
    click('Odśwież');
    await visible('Nie udało się pobrać szans');
    expect(root.textContent).not.toContain('Wrong');
    expect(request.mock.calls.slice(1).map(([url]) => url)).toEqual([scoped, scoped]);
  });

  it('drops scope and ignores late opportunities after a tenant switch', async () => {
    let finish!: (value: unknown) => void;
    const json = vi.fn(() => new Promise(resolve => { finish = resolve; }));
    request.mockResolvedValueOnce(selected()).mockResolvedValueOnce({ ok: true, status: 200, json })
      .mockResolvedValueOnce(page(1, [], 0));
    render();
    await visible('Eksport');
    click('Pokaż szanse');
    await vi.waitFor(() => expect(json).toHaveBeenCalled());
    client.tokenParsed.tenant_id = 'second';
    client.onAuthRefreshSuccess();
    await visible('Brak lejków sprzedaży');
    expect(request.mock.calls[1][1].signal.aborted).toBe(true);
    finish(await page(1, [{ title: 'Late', status: 'Open', pipelineId: id }]).json());
    await new Promise(resolve => setTimeout(resolve, 0));
    expect(root.textContent).not.toMatch(/Late|wybrany lejek/);
    expect(request.mock.calls.map(([url]) => url)).toEqual([request.mock.calls[0][0], scoped, request.mock.calls[0][0]]);
  });

  it('keeps stage order and reads only the requested list pages', async () => {
    request.mockResolvedValueOnce(page()).mockResolvedValueOnce(page(2, [{ ...row, isActive: false, stages: [] }]))
      .mockResolvedValueOnce(page());
    render();
    await visible('Aktywny');
    expect([...root.querySelectorAll('ol li')].map(item => item.textContent)).toEqual(['Zapytanie', '<b>Analiza</b>']);
    expect(root.querySelector('b, a, form, li button')).toBeNull();
    expect(root.innerHTML).not.toMatch(/private-|1001|37%/);
    click('Następna');
    await visible('Nieaktywny');
    expect(root.querySelector('ol')).toBeNull();
    click('Poprzednia');
    await visible('Strona 1');
    expect(request.mock.calls.map(([url]) => url)).toEqual([1, 2, 1].map(n =>
      'http://127.0.0.1:4200/api/sales/pipelines?page=' + n + '&pageSize=20'));
  });

  it('distinguishes malformed stages from an empty list without a lookup', async () => {
    request.mockResolvedValueOnce(page(1, [{ ...row, stages: [{ name: null }] }])).mockResolvedValueOnce(page(1, [], 0));
    render();
    await visible('Nie udało się pobrać');
    expect(request).toHaveBeenCalledTimes(1);
    click('Spróbuj ponownie');
    await visible('Brak lejków sprzedaży');
    expect(root.querySelector('li, nav')).toBeNull();
  });

  it.each([401, 403])('removes pipelines and stages on %i', async status => {
    request.mockResolvedValueOnce(page()).mockResolvedValueOnce(new Response(null, { status }));
    render();
    await visible('Eksport');
    click('Odśwież');
    await visible(status === 401 ? 'Sesja wygasła' : 'Brak uprawnień');
    expect(root.textContent).not.toMatch(/Eksport|Zapytanie/);
    expect(root.querySelector('li, nav')).toBeNull();
    expect(request).toHaveBeenCalledTimes(2);
  });

  it('aborts page two and ignores late JSON on tenant change', async () => {
    let finish!: (value: unknown) => void;
    const json = vi.fn(() => new Promise(resolve => { finish = resolve; }));
    request.mockResolvedValueOnce(page()).mockResolvedValueOnce({ ok: true, status: 200, json })
      .mockResolvedValueOnce(page(1, [], 0));
    render();
    await visible('Eksport');
    click('Następna');
    await vi.waitFor(() => expect(json).toHaveBeenCalled());
    client.tokenParsed.tenant_id = 'second';
    client.onAuthRefreshSuccess();
    await visible('Brak lejków sprzedaży');
    expect(request.mock.calls[1][1].signal.aborted).toBe(true);
    expect(request.mock.calls[2][0]).toContain('?page=1&');
    finish(await page(2).json());
    await new Promise(resolve => setTimeout(resolve, 0));
    expect(root.textContent).not.toContain('Eksport');
  });

  it('aborts the list request when leaving', async () => {
    request.mockReturnValueOnce(new Promise(() => {}));
    const fixture = render();
    await vi.waitFor(() => expect(request).toHaveBeenCalledTimes(1));
    fixture.destroy();
    expect(request.mock.calls[0][1].signal.aborted).toBe(true);
  });
});
