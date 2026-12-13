import { TestBed } from '@angular/core/testing';
import { vi } from 'vitest';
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
    const client = { token: 'test', init: async () => true, isTokenExpired: () => false };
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
});
