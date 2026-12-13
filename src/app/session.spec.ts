import { TestBed } from '@angular/core/testing';
import { vi } from 'vitest';
import { Customers } from './customers';
import { IDENTITY, Session } from './session';

describe('Local customer access', () => {
  const client = {
    init: vi.fn(), login: vi.fn(), logout: vi.fn(), clearToken: vi.fn(),
    token: 'test-only', isTokenExpired: () => false, onTokenExpired: () => {},
  };
  const request = vi.fn();
  let session: Session;

  beforeEach(() => {
    vi.resetAllMocks();
    vi.stubGlobal('fetch', request);
    TestBed.configureTestingModule({ providers: [{ provide: IDENTITY, useValue: client }] });
    session = TestBed.inject(Session);
    client.init.mockResolvedValue(true);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    history.replaceState(null, '', '/');
  });

  it('requires explicit login and uses only the registered callback', async () => {
    client.init.mockResolvedValue(false);
    await session.initialize();
    const fixture = TestBed.createComponent(Customers);
    fixture.detectChanges();
    fixture.nativeElement.querySelector('button').click();
    expect(client.init).toHaveBeenCalledWith(expect.objectContaining({ flow: 'standard', pkceMethod: 'S256' }));
    expect(client.login).toHaveBeenCalledWith(expect.objectContaining({ redirectUri: 'http://127.0.0.1:4200/callback' }));
    expect(request).not.toHaveBeenCalled();
  });

  it('cleans failed callbacks without accessing customer data', async () => {
    history.replaceState(null, '', '/callback#error=access_denied');
    client.init.mockRejectedValue(new Error());
    await session.initialize();
    expect(location.pathname + location.hash).toBe('/customers');
    expect(session.state()).toBe('failed');
    expect(request).not.toHaveBeenCalled();
  });

  it('reads only the fixed endpoint and hides results immediately on expiry', async () => {
    history.replaceState(null, '', '/callback');
    await session.initialize();
    request.mockResolvedValue(Response.json({ items: [{ id: '1', name: 'Example', status: 'Lead' }], page: 1, pageSize: 20, totalCount: 1 }));
    const fixture = TestBed.createComponent(Customers);
    fixture.detectChanges();
    await vi.waitFor(() => expect(fixture.nativeElement.textContent).toContain('Example'));
    expect(request).toHaveBeenCalledWith('http://127.0.0.1:4200/api/customers?page=1&pageSize=20', {
      headers: { Authorization: 'Bearer test-only' }, redirect: 'error',
      mode: 'same-origin', cache: 'no-store', signal: expect.anything(),
    });
    client.onTokenExpired();
    fixture.detectChanges();
    expect(fixture.nativeElement.textContent).toContain('Sesja wygasła');
    expect(fixture.nativeElement.textContent).not.toContain('Example');
    expect(client.clearToken).toHaveBeenCalled();
  });

  it.each([[401, 'Sesja wygasła'], [403, 'Brak uprawnień'], [500, 'Nie udało się pobrać']] as const)(
    'handles HTTP %i visibly', async (status, message) => {
      await session.initialize();
      request.mockResolvedValue(new Response(null, { status }));
      const fixture = TestBed.createComponent(Customers);
      fixture.detectChanges();
      await vi.waitFor(() => expect(fixture.nativeElement.textContent).toContain(message));
      expect(session.state()).toBe(status === 401 ? 'expired' : 'authenticated');
    });

  it('ends local access even if provider logout fails', async () => {
    await session.initialize();
    client.logout.mockRejectedValue(new Error());
    await session.logout();
    expect(client.clearToken).toHaveBeenCalled();
    expect(session.state()).toBe('failed');
  });
});
