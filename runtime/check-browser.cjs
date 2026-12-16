const assert = require('node:assert/strict');
const { chromium } = require('playwright');

(async () => {
  const base = process.argv[2];
  assert.match(base, /^http:\/\/127\.0\.0\.1:\d+$/);
  const browser = await chromium.launch({ channel: 'chrome' });
  try {
    const page = await browser.newPage();
    const unexpected = [];
    page.on('request', request => {
      const url = new URL(request.url());
      if (url.origin !== base || /^\/(api|auth)(\/|$)/.test(url.pathname)) unexpected.push(request.resourceType());
    });
    await page.goto(base + '/customers');
    await page.getByText('Brak konfiguracji logowania dla tego adresu.').waitFor();
    assert.equal(await page.getByRole('button', { name: 'Zaloguj się' }).count(), 0);
    await page.getByRole('link', { name: 'Strona główna' }).click();
    await page.getByRole('heading', { name: 'Witaj w OpenNexus' }).waitFor();
    assert.deepEqual(unexpected, []);
    console.log('Static Chrome navigation passed with login unavailable and no API or identity requests');
  } finally {
    await browser.close();
  }
})().catch(() => {
  console.error('Static browser check failed');
  process.exitCode = 1;
});
