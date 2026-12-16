const assert = require('node:assert/strict');
const { chromium } = require('playwright');
const { createHash, X509Certificate } = require('node:crypto');
const { readFileSync } = require('node:fs');
const http = require('node:http');
const https = require('node:https');
const { once } = require('node:events');

async function check(dir, base, web, kc) {
  assert.equal(base, 'https://127.0.0.1:18443');
  for (const address of [web, kc]) assert.match(address, /^127\.0\.0\.1:\d+$/);
  const cert = readFileSync(dir + '/cert.pem');
  const key = readFileSync(dir + '/key.pem');
  const spki = new X509Certificate(cert).publicKey.export({ type: 'spki', format: 'der' });
  const pin = createHash('sha256').update(spki).digest('base64');
  // Test-only TLS edge. /api stays on the static server and returns 404.
  const edge = https.createServer({ key, cert }, (req, res) => {
    const auth = req.url.startsWith('/auth/');
    const upstream = (auth ? https : http).request({
      hostname: '127.0.0.1', port: (auth ? kc : web).split(':')[1], ca: cert,
      path: req.url, method: req.method, headers: req.headers,
    }, response => {
      res.writeHead(response.statusCode, response.headers);
      response.pipe(res);
    });
    upstream.on('error', () => res.destroy());
    req.pipe(upstream);
  });
  let browser;
  try {
    edge.listen(18443, '127.0.0.1');
    await once(edge, 'listening');
    browser = await chromium.launch({ channel: 'chrome', args: ['--ignore-certificate-errors-spki-list=' + pin] });
    const page = await browser.newPage();
    const disabled = page.getByText('Brak konfiguracji logowania dla tego adresu.');
    await page.goto('http://' + web + '/customers');
    await disabled.waitFor();
    const violations = [];
    await page.route('**/*', async route => {
      const request = route.request();
      const url = new URL(request.url());
      if (url.origin !== base || (await request.headerValue('authorization') && !url.pathname.startsWith('/api/'))) {
        violations.push(request.resourceType());
        return route.abort();
      }
      return route.continue();
    });

    const config = base + '/staging.json';
    await page.route(config, route => route.fulfill({
      json: { enabled: true, realm: 'sample', clientId: 'panel', url: 'https://other.invalid' },
    }));
    await page.goto(base + '/customers?enabled=true');
    await disabled.waitFor();
    await page.unroute(config);

    await page.goto(base + '/customers');
    await page.getByRole('button', { name: 'Zaloguj się' }).click();
    const issuer = base + '/auth/realms/sample';
    await page.waitForURL(issuer + '/protocol/openid-connect/auth**');
    const params = new URL(page.url()).searchParams;
    assert.equal(params.get('redirect_uri'), base + '/callback');
    assert.equal(params.get('code_challenge_method'), 'S256');
    assert.equal(params.get('client_id'), 'panel');
    await page.locator('#username').fill('tester');
    await page.locator('#password').fill(readFileSync(dir + '/password', 'utf8').trim());
    const [api] = await Promise.all([
      page.waitForResponse(r => r.url().startsWith(base + '/api/customers?')),
      page.locator('#kc-login').click(),
    ]);
    assert.equal(api.status(), 404);
    const bearer = await api.request().headerValue('authorization');
    assert.ok(bearer?.startsWith('Bearer '));
    assert.equal(JSON.parse(Buffer.from(bearer.split('.')[1], 'base64url')).iss, issuer);
    assert.equal(page.url(), base + '/customers');
    const [logoutResponse] = await Promise.all([
      page.waitForResponse(issuer + '/protocol/openid-connect/logout'),
      page.waitForResponse(r => r.url() === base + '/customers' && r.request().isNavigationRequest()),
      page.getByRole('button', { name: 'Wyloguj się' }).click(),
    ]);
    const logout = logoutResponse.request();
    assert.equal(logout.method(), 'POST');
    assert.equal(new URLSearchParams(logout.postData()).get('post_logout_redirect_uri'), base + '/customers');
    await page.getByRole('button', { name: 'Zaloguj się' }).waitFor();
    assert.equal(page.url(), base + '/customers');
    assert.deepEqual(violations, []);
    console.log('Staging HTTPS: invalid config rejected, PKCE, issuer, same-origin bearer, API 404 and logout passed');
  } finally {
    await browser?.close();
    edge.close();
  }
}
check(...process.argv.slice(2)).catch(error => {
  // No URLs, tokens, credentials or raw browser errors.
  console.error('Staging identity check failed at line', error.stack?.match(/staging[.]cjs:(\d+):/)?.[1] ?? 'unknown');
  process.exitCode = 1;
});
