import { vi } from 'vitest';
import { stagingConfig } from './staging';

describe('Public staging identity', () => {
  const origin = 'https://127.0.0.1:9443';
  const config = { enabled: true, realm: 'test-realm', clientId: 'web' };
  const request = vi.fn();
  beforeEach(() => {
    vi.stubGlobal('location', new URL(origin + '/customers?realm=other'));
    vi.stubGlobal('fetch', request.mockReset());
  });
  afterEach(() => vi.unstubAllGlobals());

  it('uses only same-origin paths and does not follow redirects', async () => {
    request.mockResolvedValue(Response.json(config));
    expect(await stagingConfig()).toEqual({ url: origin + '/auth', realm: 'test-realm', clientId: 'web' });
    expect(request).toHaveBeenCalledWith('/staging.json', expect.objectContaining({
      credentials: 'omit', redirect: 'error', mode: 'same-origin', cache: 'no-store',
    }));
  });

  it('does not fetch over HTTP', async () => {
    vi.stubGlobal('location', new URL('http://127.0.0.1:4200'));
    expect(await stagingConfig()).toBeNull();
    expect(request).not.toHaveBeenCalled();
  });

  it.each([null, {}, { ...config, enabled: 'true' }, { ...config, enabled: false },
    { ...config, url: 'https://other.invalid' }, { ...config, clientSecret: 'invalid' },
    { ...config, realm: '../other' }, { ...config, realm: 'x?y' }, { ...config, clientId: '' },
    { ...config, clientId: ['web'] }].map(data => ({ data })))('rejects invalid configuration %#', async ({ data }) => {
    request.mockResolvedValue(Response.json(data));
    expect(await stagingConfig()).toBeNull();
  });

  it('stays unconfigured when absent, redirected or served as HTML', async () => {
    request.mockResolvedValueOnce(new Response(null, { status: 404 })).mockRejectedValueOnce(new TypeError())
      .mockResolvedValueOnce(new Response(JSON.stringify(config), { headers: { 'content-type': 'text/html' } }));
    for (let i = 0; i < 3; i++) expect(await stagingConfig()).toBeNull();
  });
});
