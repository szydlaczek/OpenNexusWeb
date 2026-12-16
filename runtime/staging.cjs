const assert = require('node:assert/strict');
const { chromium } = require('playwright');
const { createHash, X509Certificate } = require('node:crypto');
const { readFileSync } = require('node:fs');
const http = require('node:http');
const https = require('node:https');
const { once } = require('node:events');

async function check(dir, base, web, kc, mode) {
  assert.equal(base, 'https://127.0.0.1:18443');
  for (const address of [web, kc]) assert.match(address, /^127\.0\.0\.1:\d+$/);
  const cert = readFileSync(dir + '/cert.pem');
  const key = readFileSync(dir + '/key.pem');
  const spki = new X509Certificate(cert).publicKey.export({ type: 'spki', format: 'der' });
  const pin = createHash('sha256').update(spki).digest('base64');
  const full = mode === 'api';
  const host = new URL(base).host;
  // The edge owns routing and proxy headers. Never forward caller-supplied overrides.
  function forward(incoming, remoteAddress) {
    const headers = { ...incoming };
    for (const name of Object.keys(headers)) {
      if (/^(forwarded$|x-forwarded-|x-real-ip$|x-original-|connection$)/.test(name)) delete headers[name];
    }
    headers['x-forwarded-host'] = host;
    headers['x-forwarded-proto'] = 'https';
    headers['x-forwarded-for'] = remoteAddress;
    return headers;
  }
  assert.deepEqual(forward({
    forwarded: 'host=other.invalid', 'x-forwarded-proto': 'http', 'x-forwarded-host': 'other.invalid',
    'x-forwarded-for': '192.0.2.1', 'x-real-ip': '192.0.2.1',
  }, '127.0.0.1'), {
    'x-forwarded-host': host, 'x-forwarded-proto': 'https', 'x-forwarded-for': '127.0.0.1',
  });
  const edge = https.createServer({ key, cert }, (req, res) => {
    if (req.headers.host !== host || !req.url.startsWith('/')) {
      res.writeHead(400).end();
      return;
    }
    const api = full && req.url.startsWith('/api/');
    const headers = forward(req.headers, req.socket.remoteAddress);
    if (api) delete headers.cookie;
    const auth = req.url.startsWith('/auth/');
    const upstream = (auth ? https : http).request({
      hostname: '127.0.0.1', port: api ? 5080 : (auth ? kc : web).split(':')[1], ca: cert,
      path: req.url, method: req.method, headers,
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
      json: { enabled: true, realm: 'web', clientId: 'web', url: 'https://other.invalid' },
    }));
    await page.goto(base + '/customers?enabled=true');
    await disabled.waitFor();
    await page.unroute(config);

    await page.goto(base + '/customers');
    await page.getByRole('button', { name: 'Zaloguj się' }).click();
    const issuer = base + '/auth/realms/web';
    await page.waitForURL(issuer + '/protocol/openid-connect/auth**');
    const params = new URL(page.url()).searchParams;
    assert.equal(params.get('redirect_uri'), base + '/callback');
    assert.equal(params.get('code_challenge_method'), 'S256');
    assert.equal(params.get('client_id'), 'web');
    await page.locator('#username').fill('dev');
    await page.locator('#password').fill(readFileSync(dir + '/password', 'utf8').trim());
    const [api] = await Promise.all([
      page.waitForResponse(r => r.url().startsWith(base + '/api/customers?')),
      page.locator('#kc-login').click(),
    ]);
    assert.equal(api.status(), full ? 200 : 404);
    const bearer = await api.request().headerValue('authorization');
    assert.ok(bearer?.startsWith('Bearer '));
    const claims = JSON.parse(Buffer.from(bearer.split('.')[1], 'base64url'));
    const realm = JSON.parse(readFileSync(dir + '/web-realm.json', 'utf8'));
    assert.equal(claims.iss, issuer);
    assert.ok([].concat(claims.aud).includes('opennexus-api'));
    assert.equal(claims.sub, realm.users.find(user => user.username === 'dev').id);
    assert.equal(claims.tenant_id, realm.clients[0].protocolMappers[1].config['claim.value']);
    if (full) {
      assert.deepEqual((await api.json()).items, []);
      await checkCustomers(page, base, dir);
    }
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
    console.log('Staging HTTPS: invalid config rejected, PKCE, issuer, audience, same-origin bearer and logout passed');
  } finally {
    await browser?.close();
    edge.close();
  }
}
async function checkCustomers(page, base, dir) {
  const endpoint = base + '/api/customers';
  const click = name => page.getByRole('button', { name, exact: true }).click();
  const name = 'Staging customer';
  let writes = 0;
  page.on('request', req => {
    if (req.method() === 'POST' && req.url() === endpoint) writes++;
  });
  await click('Dodaj klienta');
  await page.locator('form').getByLabel('Nazwa').fill(name);
  const [created] = await Promise.all([page.waitForResponse(endpoint), click('Zapisz')]);
  assert.equal(created.status(), 201);
  const { id } = await created.json();
  assert.ok(id);
  const [read] = await Promise.all([page.waitForResponse(endpoint + '/' + id), click('Edytuj ' + name)]);
  assert.equal(read.status(), 200);
  const detail = await read.json();
  assert.equal(detail.id, id);
  assert.equal(detail.name, name);
  await click('Anuluj');
  await page.getByRole('button', { name: 'Edytuj ' + name }).waitFor();
  require('node:child_process').execFileSync('python3', ['dev/seed.py', dir, 'deny'], { stdio: 'ignore' });
  const [denied] = await Promise.all([
    page.waitForResponse(r => r.url().startsWith(endpoint + '?')), click('Odśwież'),
  ]);
  assert.equal(denied.status(), 403);
  await page.getByText('Brak uprawnień', { exact: false }).waitFor();
  assert.equal(await page.locator('li').count(), 0);
  assert.equal(writes, 1);
  console.log('Directory membership, customer create, readback and revoked access passed');
}

check(...process.argv.slice(2)).catch(error => {
  // No URLs, tokens, credentials or raw browser errors.
  console.error('Staging identity check failed at line', error.stack?.match(/staging[.]cjs:(\d+):/)?.[1] ?? 'unknown');
  process.exitCode = 1;
});
