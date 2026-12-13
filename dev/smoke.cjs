const { chromium } = require('playwright');
const { X509Certificate, createHash } = require('node:crypto');
const { readFileSync } = require('node:fs');
const { execFileSync } = require('node:child_process');
const assert = require('node:assert/strict');

const state = process.argv[2];
const base = 'http://127.0.0.1:4200';
const cert = new X509Certificate(readFileSync(state + '/tls.crt'));
const pin = createHash('sha256').update(cert.publicKey.export({ format: 'der', type: 'spki' })).digest('base64');
const grant = mode => execFileSync('python3', ['dev/seed.py', state, mode]);

async function check(browser, expiry) {
  const page = await browser.newPage({ viewport: { width: 320, height: 640 } });
  const click = name => page.getByRole('button', { name, exact: true }).click();
  const visible = text => page.getByText(text).first().waitFor();
  const customers = status => page.waitForResponse(response =>
    response.url().startsWith(base + '/api/customers?') && response.status() === status);

  if (expiry) await page.clock.install();
  assert.equal((await page.request.get(base + '/api/customers')).status(), 401);
  await page.goto(base);
  await page.getByText('Przejdź do klientów').click();
  await click('Zaloguj się');
  await page.waitForURL('https://localhost:8443/realms/web/protocol/openid-connect/auth**');
  await page.locator('#username').fill('dev@example.test');
  await page.locator('#password').fill(readFileSync(state + '/password', 'utf8'));
  const [response] = await Promise.all([customers(200), page.locator('#kc-login').click()]);
  assert.deepEqual((await response.json()).items.map(item => item.name), ['Demo Web']);
  await visible('Demo Web');
  assert.equal(page.url(), base + '/customers');
  console.log('Anonymous 401, email sign-in and isolated customer list 200 passed');

  if (expiry) {
    await page.clock.fastForward(360000);
    await visible('Sesja wygasła');
    assert.equal(await page.locator('li').count(), 0);
    console.log('Expiry passed with a six-minute browser clock advance');
    return;
  }
  grant('deny');
  try {
    await Promise.all([customers(403), click('Odśwież')]);
    await visible('Brak uprawnień');
    assert.equal(await page.locator('li').count(), 0);
  } finally {
    grant('allow');
  }
  await Promise.all([customers(200), click('Odśwież')]);
  await visible('Demo Web');
  grant('paging-fixture');
  const search = page.getByRole('searchbox', { name: 'Nazwa lub e-mail' });
  const status = page.getByRole('combobox', { name: 'Status' });
  async function verifyPage(action, number, filter, count, name) {
    const [response] = await Promise.all([customers(200), action()]);
    const params = new URL(response.url()).searchParams;
    assert.equal(params.get('search'), 'Paging');
    assert.equal(params.get('status'), filter);
    assert.equal(params.get('page'), String(number));
    const result = await response.json();
    assert.equal(result.totalCount, count);
    assert.equal(result.page, number);
    await visible('Liczba wyników: ' + count + ' · Strona ' + number);
    await visible(name);
    assert.equal(await page.locator('li').count(), result.items.length);
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
  }
  await verifyPage(() => search.fill('Paging'), 1, null, 22, 'Paging 01');
  await verifyPage(() => status.selectOption('Active'), 1, 'Active', 21, 'Paging 01');
  await verifyPage(() => click('Następna'), 2, 'Active', 21, 'Paging 21');
  await verifyPage(() => status.selectOption('Inactive'), 1, 'Inactive', 1, 'Paging 22');
  console.log('Search, filtered totals, second page and status reset passed at 320px');
  await Promise.all([
    page.waitForResponse(r => r.url() === 'https://localhost:8443/realms/web/protocol/openid-connect/logout'
      && r.request().method() === 'POST' && r.status() === 302),
    click('Wyloguj się'),
  ]);
  await visible('Zaloguj się, aby');
  assert.equal(await page.locator('li').count(), 0);
  console.log('Directory revocation 403, restoration 200 and logout passed');
}

(async () => {
  const browser = await chromium.launch({ channel: 'chrome', args: ['--ignore-certificate-errors-spki-list=' + pin] });
  try {
    await check(browser, true);
    await check(browser, false);
  } finally {
    await browser.close();
  }
})().catch(error => {
  // Browser error details may include callback parameters.
  console.error('Browser smoke failed', error.name);
  process.exitCode = 1;
});
