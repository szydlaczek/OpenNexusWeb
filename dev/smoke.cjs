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

// Use the normal SPA session for these assertions. Keep the bearer on loopback only.
async function checkMembership(page, response, owner) {
  const api = 'http://127.0.0.1:5080/api/';
  const local = {
    headers: { Authorization: await response.request().headerValue('authorization') },
    maxRedirects: 0,
  };
  const get = path => page.request.get(api + path, local);
  const me = await get('me');
  assert.equal(me.status(), 200);
  const profile = await me.json();
  assert.equal(profile.hasActiveMembership, true);
  assert.equal(profile.isOwner, owner);
  if (!owner) {
    assert.deepEqual(profile.permissions, ['customers.read']);
    console.log('Reader confirmed without Owner or write access');
    return;
  }

  const tenants = await get('tenants');
  assert.equal(tenants.status(), 200);
  const list = await tenants.json();
  assert.equal(list.totalCount, 1);
  assert.equal(list.items[0].name, 'Web Demo');
  assert.equal(list.items[0].id, profile.tenantId);
  const foreignTenant = readFileSync(state + '/foreign-tenant', 'utf8');
  const foreignCustomer = readFileSync(state + '/foreign-customer', 'utf8');
  assert.equal((await get('tenants/' + foreignTenant)).status(), 404);
  assert.equal((await get('customers/' + foreignCustomer)).status(), 404);
  // Use an existing ID so even an unexpected provisioner cannot create a tenant.
  const denied = await page.request.post(api + 'tenants', {
    ...local, data: { id: profile.tenantId, name: 'Web Demo' },
  });
  assert.equal(denied.status(), 403);
  console.log('Demo Owner confirmed, one tenant, foreign tenant and customer 404, provisioning 403');
}

async function checkPipelines(page, click, visible) {
  const url = number => base + '/api/sales/pipelines?page=' + number + '&pageSize=20';
  const requests = [];
  const track = request => {
    if (request.url().startsWith(base + '/api/')) requests.push([request.method(), request.url()]);
  };
  async function verifyRole(response, permission) {
    const profile = await page.request.get('http://127.0.0.1:5080/api/me', {
      headers: { Authorization: await response.request().headerValue('authorization') }, maxRedirects: 0,
    });
    assert.deepEqual((await profile.json()).permissions, [permission]);
  }
  grant('pipelines-reader');
  page.on('request', track);
  const [first] = await Promise.all([
    page.waitForResponse(url(1)), page.getByRole('link', { name: 'Lejki sprzedaży', exact: true }).click(),
  ]);
  assert.equal(first.status(), 200);
  await verifyRole(first, 'sales.pipelines.read');
  await visible('Liczba lejków: 21 · Strona 1 z 2');
  const names = page.locator('main ul > li strong');
  assert.deepEqual(await names.allTextContents(), ['Demo',
    ...Array.from({ length: 19 }, (_, i) => 'Local ' + String(i + 1).padStart(2, '0'))]);
  assert.equal(await page.locator('main ul > li > span').first().innerText(), 'Aktywny');
  const [second] = await Promise.all([page.waitForResponse(url(2)), click('Następna')]);
  assert.equal(second.status(), 200);
  await visible('Liczba lejków: 21 · Strona 2 z 2');
  assert.deepEqual(await names.allTextContents(), ['Local 20']);
  assert.equal(await page.locator('main ul > li > span').innerText(), 'Nieaktywny');
  const [pipeline] = (await second.json()).items;
  assert.deepEqual(pipeline.stages.map(stage => stage.name), ['Review', 'Agreement']);
  assert.deepEqual(await page.locator('main ol li').allTextContents(), ['Review', 'Agreement']);
  assert.ok(!(await page.locator('main').innerText()).includes(pipeline.id));
  assert.equal(await page.locator('main a, main form').count(), 0);
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));

  grant('opportunities-reader');
  const [denied] = await Promise.all([page.waitForResponse(url(2)), click('Odśwież')]);
  assert.equal(denied.status(), 403);
  await verifyRole(denied, 'sales.opportunities.read');
  await visible('Brak uprawnień do odczytu lejków sprzedaży');
  assert.equal(await page.locator('main li').count(), 0);
  page.off('request', track);
  assert.deepEqual(requests, [1, 2, 2].map(number => ['GET', url(number)]));
  console.log('Pipelines read only: isolation, pagination, stage order and revocation passed');
}

const opportunityOperations = base + '/api/metadata/entities/sales.opportunity/operations';

async function checkPipelineScope(page, click, visible) {
  const pipelines = base + '/api/sales/pipelines?page=';
  const opportunities = base + '/api/sales/opportunities';
  const all = opportunities + '?page=1&pageSize=20';
  const requests = [];
  const expected = [];
  const track = request => {
    if (request.url().startsWith(base + '/api/')) requests.push([request.method(), request.url()]);
  };
  page.on('request', track);
  async function get(url, action, status = 200) {
    expected.push(['GET', url]);
    const [response] = await Promise.all([page.waitForResponse(url), action()]);
    assert.equal(response.status(), status);
    return response;
  }
  const link = name => page.getByRole('link', { name, exact: true }).click();
  const rights = async response => {
    const profile = await page.request.get('http://127.0.0.1:5080/api/me', {
      headers: { Authorization: await response.request().headerValue('authorization') }, maxRedirects: 0,
    });
    return (await profile.json()).permissions.sort();
  };
  grant('pipelines-reader');
  const first = await get(pipelines + '1&pageSize=20', () => link('Lejki sprzedaży'));
  const demo = (await first.json()).items[0];
  const scope = '&pipelineId=' + demo.id;
  const denied = await get(all + scope, () => click('Pokaż szanse: Demo'), 403);
  await visible('Brak uprawnień do odczytu szans sprzedaży');
  assert.deepEqual(await rights(denied), ['sales.pipelines.read']);
  assert.equal(await page.locator('main li').count(), 0);
  assert.deepEqual(requests, expected);

  grant('sales-reader');
  const scoped = await get(all + scope, () => click('Odśwież'));
  assert.deepEqual(await rights(scoped), ['sales.opportunities.read', 'sales.pipelines.read']);
  await visible('Liczba szans: 21 · Strona 1 z 2');
  assert.equal(page.url(), base + '/pipelines');
  assert.ok(!(await page.locator('main').innerText()).includes('Initial'));
  await get(all + '&status=Open' + scope, () => page.getByRole('combobox').selectOption('Open'));
  const next = opportunities + '?page=2&pageSize=20&status=Open' + scope;
  const second = await get(next, () => click('Następna'));
  const [deal] = (await second.json()).items;
  assert.equal(deal.pipelineId, demo.id);
  await visible('Liczba szans: 21 · Strona 2 z 2');
  await get(next, () => click('Odśwież'));
  await get(opportunities + '/' + deal.id, () => click('Otwórz szansę Demo deal 21'));
  expected.push(['GET', opportunityOperations]);
  await page.getByRole('heading', { name: deal.title, exact: true }).waitFor();
  await get(next, () => click('Wróć do szans sprzedaży'));
  await visible('Liczba szans: 21 · Strona 2 z 2');
  assert.equal(await page.getByRole('combobox').inputValue(), 'Open');
  await get(pipelines + '1&pageSize=20', () => click('Wróć do lejków'));
  const last = await get(pipelines + '2&pageSize=20', () => click('Następna'));
  const [other] = (await last.json()).items;
  assert.notEqual(other.id, demo.id);
  await get(all + '&pipelineId=' + other.id, () => click('Pokaż szanse: Local 20'));
  await visible('Liczba szans: 1 · Strona 1 z 1');
  assert.deepEqual(await page.locator('main li strong').allTextContents(), ['Demo deal 22']);
  await get(all, () => link('Wszystkie szanse sprzedaży'));
  await visible('Liczba szans: 22 · Strona 1 z 2');
  assert.equal(page.url(), base + '/opportunities');
  assert.equal(await page.getByText('Zakres: wybrany lejek sprzedaży').count(), 0);
  page.off('request', track);
  assert.deepEqual(requests, expected);
  console.log('Pipeline scope: independent grants, no fallback, two pipelines, paging, status, detail return and clear passed');
}

async function checkOpportunityCreation(page, click, visible) {
  const endpoint = base + '/api/sales/opportunities';
  const writes = [];
  const track = request => {
    if (request.url().startsWith(endpoint) && request.method() === 'POST') writes.push(request);
  };
  page.on('request', track);
  grant('opportunity-creator');
  const [list] = await Promise.all([
    page.waitForResponse(base + '/api/sales/pipelines?page=1&pageSize=20'),
    page.getByRole('link', { name: 'Lejki sprzedaży', exact: true }).click(),
  ]);
  const pipeline = (await list.json()).items.find(item => item.name === 'Local 01');
  const stage = pipeline.stages.find(item => item.name === 'Agreement');
  assert.ok(pipeline.isActive && stage.isActive);
  const scoped = endpoint + '?page=1&pageSize=20&pipelineId=' + pipeline.id;
  const form = page.locator('app-opportunity-form form');
  const title = form.getByRole('textbox', { name: 'Tytuł', exact: true });
  async function fill(value) {
    await click('Dodaj szansę: Local 01');
    await form.getByRole('combobox', { name: 'Etap', exact: true }).selectOption({ label: stage.name });
    await title.fill(value);
    await form.getByRole('textbox', { name: 'Kwota', exact: true }).fill('1450,05');
    await form.getByRole('combobox', { name: 'Waluta', exact: true }).selectOption('EUR');
  }
  const post = () => page.waitForResponse(r => r.url() === endpoint && r.request().method() === 'POST');
  await fill('Local offer');
  const [created, denied] = await Promise.all([
    post(), page.waitForResponse(scoped), page.getByRole('button', { name: 'Zapisz szansę' }).dblclick(),
  ]);
  assert.equal(created.status(), 201);
  assert.equal(denied.status(), 403);
  await visible('Szansa została zapisana.');
  await visible('Brak uprawnień do odczytu szans');
  const profile = await page.request.get('http://127.0.0.1:5080/api/me', {
    headers: { Authorization: await created.request().headerValue('authorization') }, maxRedirects: 0,
  });
  assert.deepEqual((await profile.json()).permissions.sort(), ['sales.opportunities.create', 'sales.pipelines.read']);
  assert.equal(writes.length, 1);
  const expected = { title: 'Local offer', amount: 1450.05, currency: 'EUR', pipelineId: pipeline.id, stageId: stage.id };
  assert.deepEqual(writes[0].postDataJSON(), expected);
  const location = created.headers().location;
  assert.match(location, /^\/api\/sales\/opportunities\/[a-f0-9-]{36}$/i);
  await click('Wróć do lejków');
  await fill('Denied offer');
  grant('sales-reader');
  const [refused] = await Promise.all([post(), click('Zapisz szansę')]);
  assert.equal(refused.status(), 403);
  await visible('Brak uprawnień do dodania szansy');
  assert.equal(await title.inputValue(), 'Denied offer');
  await click('Wróć do lejków');
  const [read] = await Promise.all([page.waitForResponse(scoped), click('Pokaż szanse: Local 01')]);
  assert.equal(read.status(), 200);
  const result = await read.json();
  assert.equal(result.totalCount, 1);
  assert.equal(location, '/api/sales/opportunities/' + result.items[0].id);
  for (const [field, value] of Object.entries(expected)) assert.equal(result.items[0][field], value);
  await visible('Local offer');
  assert.equal(writes.length, 2);
  page.off('request', track);
  console.log('Opportunity creation: one POST, active stage, 201 with list denial, revoked create 403 and persisted values passed');
}

async function checkClosing(page, click, visible) {
  const endpoint = base + '/api/sales/opportunities';
  const list = endpoint + '?page=1&pageSize=20';
  const filtered = list + '&status=Open';
  const writes = [];
  const track = request => {
    if (request.url().startsWith(base + '/api/') && request.method() !== 'GET') writes.push(request);
  };
  grant('closing-fixture');
  grant('opportunity-updater');
  page.on('request', track);
  const [initial] = await Promise.all([
    page.waitForResponse(list), page.getByRole('link', { name: 'Szanse sprzedaży', exact: true }).click(),
  ]);
  const headers = { Authorization: await initial.request().headerValue('authorization') };
  const profile = await page.request.get('http://127.0.0.1:5080/api/me', { headers, maxRedirects: 0 });
  assert.deepEqual((await profile.json()).permissions.sort(), ['sales.opportunities.read', 'sales.opportunities.update']);
  await visible('Linked sale');
  const [open] = await Promise.all([
    page.waitForResponse(filtered), page.getByRole('combobox', { name: 'Status' }).selectOption('Open'),
  ]);
  const rows = (await open.json()).items;
  const reason = 'Fixture <b>text</b>';
  const draft = page.getByRole('textbox', { name: /Przyczyna przegranej/ });
  const other = rows.find(row => row.title === 'Demo deal 1');
  const url = item => endpoint + '/' + item.id;
  const confirm = status => page.getByRole('button', {
    name: status === 'Lost' ? 'Potwierdź przegraną' : 'Potwierdź wygraną', exact: true,
  });
  async function prepare(item, action, target) {
    const [read] = await Promise.all([page.waitForResponse(url(item)), action()]);
    await click(target === 'Lost' ? 'Oznacz jako przegraną' : 'Oznacz jako wygraną');
    await confirm(target).waitFor();
    if (target === 'Lost') {
      assert.equal(await draft.inputValue(), '');
      await draft.fill('  ' + reason + '  ');
    }
    return read.json();
  }
  async function submit(item, status, target) {
    const [response] = await Promise.all([page.waitForResponse(url(item) + '/status'), confirm(target).dblclick()]);
    assert.equal(response.status(), status);
    assert.equal(response.request().method(), 'POST');
    const expected = { status: target, expectedVersion: item.version };
    if (target === 'Lost') expected.reason = reason;
    assert.deepEqual(response.request().postDataJSON(), expected);
  }
  for (const [target, title] of [['Won', 'Linked sale'], ['Lost', 'Second sale']]) {
    const linked = rows.find(row => row.title === title);
    const count = writes.length;
    const before = await prepare(linked, () => click('Otwórz szansę ' + title), target);
    assert.ok(before.contactId && before.customerId && before.stageId && before.pipelineId);
    assert.equal(before.description, 'Keep this description');
    assert.equal(before.customFields.marker, 'retain');
    grant('opportunities-reader');
    await submit(before, 403, target);
    await visible('Brak uprawnień do oznaczenia');
    assert.equal(await page.locator('main h2, main .description, main time, main textarea').count(), 0);
    grant('opportunity-updater');
    const fresh = await prepare(linked, () => click('Odśwież szczegóły'), target);
    assert.deepEqual(fresh, before);
    assert.equal(writes.length, count + 1);
    const [readback] = await Promise.all([page.waitForResponse(url(linked)), submit(fresh, 200, target)]);
    await visible(target === 'Lost' ? 'Status: Przegrana' : 'Status: Wygrana');
    const after = await readback.json();
    assert.equal(after.status, target);
    if (target === 'Lost') {
      assert.equal(after.lostReason, reason);
      assert.equal(await page.locator('main .lost-reason').textContent(), reason);
      assert.equal(await page.locator('main .lost-reason b').count(), 0);
    }
    assert.equal(after.version, before.version + 1);
    assert.ok(after.closedAt);
    assert.equal(after.probability, target === 'Lost' ? 0 : 100);
    for (const key of ['id', 'title', 'description', 'pipelineId', 'stageId', 'customerId', 'contactId',
      'amount', 'currency', 'customFields', 'expectedCloseOn']) assert.deepEqual(after[key], before[key]);
    assert.equal(writes.length, count + 2);
    const [back] = await Promise.all([page.waitForResponse(filtered), click('Wróć do szans sprzedaży')]);
    assert.ok(!(await back.json()).items.some(item => item.id === linked.id));
    await visible('Demo deal 1');
    assert.equal(await page.getByRole('combobox', { name: 'Status' }).inputValue(), 'Open');
  }
  const [losses] = await Promise.all([
    page.waitForResponse(list + '&status=Lost'), page.getByRole('combobox', { name: 'Status' }).selectOption('Lost'),
  ]);
  assert.equal((await losses.json()).totalCount, 1);
  await visible('Second sale');
  assert.ok(!(await page.locator('main').innerText()).includes(reason));
  await Promise.all([page.waitForResponse(filtered), page.getByRole('combobox', { name: 'Status' }).selectOption('Open')]);
  console.log('Opportunity loss: single POST, revoked update, linked data, plain text detail and list privacy passed');
  const stale = await prepare(other, () => click('Otwórz szansę Demo deal 1'), 'Won');
  const concurrent = await page.request.post(url(other) + '/status', {
    headers, maxRedirects: 0, data: { status: 'Won', expectedVersion: stale.version },
  });
  assert.equal(concurrent.status(), 200);
  await submit(stale, 409, 'Won');
  await visible('Szansa uległa zmianie');
  assert.equal(await confirm('Won').count(), 0);
  const [latest] = await Promise.all([page.waitForResponse(url(other)), click('Odśwież szczegóły')]);
  await visible('Status: Wygrana');
  assert.equal((await latest.json()).version, stale.version + 1);
  assert.equal(writes.length, 5);
  page.off('request', track);
  console.log('Opportunity win: independent grants, revoked update, single POST, linked values, filtered return and 409 passed');
}

async function check(browser, scenario) {
  const owner = scenario === 'owner';
  const expiry = scenario === 'expiry';
  const context = await browser.newContext({ timezoneId: 'Europe/Warsaw', viewport: { width: 320, height: 640 } });
  const page = await context.newPage();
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
  await page.locator('#username').fill(owner ? 'admin@example.test' : 'dev@example.test');
  await page.locator('#password').fill(readFileSync(state + (owner ? '/admin-password' : '/password'), 'utf8'));
  const [response] = await Promise.all([customers(200), page.locator('#kc-login').click()]);
  assert.deepEqual((await response.json()).items.map(item => item.name), ['Demo Web']);
  await visible('Demo Web');
  assert.equal(page.url(), base + '/customers');
  console.log('Anonymous 401, email sign-in and isolated customer list 200 passed');

  const contactPost = r => r.url() === base + '/api/contacts' && r.request().method() === 'POST';
  if (!expiry) await checkMembership(page, response, owner);
  if (owner) {
    const docs = await context.newPage();
    const [spec] = await Promise.all([
      docs.waitForResponse('http://127.0.0.1:5080/openapi/v1.json'),
      docs.goto('http://127.0.0.1:5080/swagger'),
    ]);
    assert.equal(spec.status(), 200);
    assert.ok(!(await spec.request().headerValue('authorization')));
    const documentSpec = await spec.json();
    assert.ok(documentSpec.paths['/api/search'].post);
    assert.ok(documentSpec.paths['/api/activities/{id}/complete'].post.responses['409']);
    assert.ok(documentSpec.paths['/api/activities/{id}/reopen'].post.responses['409']);
    assert.ok(documentSpec.paths['/api/activities/{id}/basic-details'].put.responses['409']);
    const edit = documentSpec.paths['/api/contacts/{id}/basic-details'].put;
    assert.ok(edit.responses['409']);
    const ref = edit.requestBody.content['application/json'].schema.$ref;
    const schema = documentSpec.components.schemas[ref.split('/').at(-1)];
    assert.deepEqual(schema.required.sort(), ['expectedVersion', 'firstName', 'isActive', 'lastName']);
    assert.deepEqual(Object.keys(schema.properties).sort(),
      ['email', 'expectedVersion', 'firstName', 'isActive', 'jobTitle', 'lastName', 'phone']);
    await docs.locator('.opblock-post .opblock-summary-path').filter({ hasText: '/api/search' }).first().waitFor();
    await docs.close();
    console.log('Swagger UI rendered POST /api/search from anonymous OpenAPI 200 alongside Owner on the same stack');

    await page.getByRole('link', { name: 'Kontakty', exact: true }).click();
    await visible('W tej firmie nie ma jeszcze kontaktów');
    await Promise.all([customers(200), page.getByRole('link', { name: 'Klienci', exact: true }).click()]);
    await click('Edytuj Demo Web');
    await page.getByRole('button', { name: 'Zapisz', exact: true }).waitFor();
    await click('Anuluj');
    await visible('Demo Web');
    const customerId = (await response.json()).items[0].id;
    await click('Kontakty klienta Demo Web');
    await visible('Ten klient nie ma jeszcze kontaktów');
    await click('Dodaj kontakt');
    await page.getByLabel('Imię (wymagane)').fill('Maria');
    await page.getByLabel('Nazwisko (wymagane)').fill('Zima');
    const email = page.getByLabel('E-mail', { exact: true });
    await email.fill('invalid');
    const [invalid] = await Promise.all([page.waitForResponse(contactPost), click('Zapisz kontakt')]);
    assert.equal(invalid.status(), 400);
    await visible('Podaj poprawny adres e-mail');
    await email.fill('maria@example.test');
    await page.getByLabel('Telefon').fill('123456789');
    await page.getByLabel('Stanowisko').fill('Dyrektor');
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
    let writes = 0;
    page.on('request', r => {
      if (r.url() === base + '/api/contacts' && r.method() === 'POST') writes++;
    });
    const [created, refreshed] = await Promise.all([
      page.waitForResponse(contactPost),
      page.waitForResponse(r => r.url().startsWith(base + '/api/contacts?')),
      page.getByRole('button', { name: 'Zapisz kontakt' }).evaluate(button => {
        button.click();
        button.click();
      }),
    ]);
    assert.equal(created.status(), 201);
    assert.deepEqual(created.request().postDataJSON(), {
      customerId, firstName: 'Maria', lastName: 'Zima', email: 'maria@example.test',
      phone: '123456789', jobTitle: 'Dyrektor', isActive: true,
    });
    const record = await created.json();
    assert.equal(created.headers().location, '/api/contacts/' + record.id);
    assert.equal(record.customerId, customerId);
    const contacts = await refreshed.json();
    assert.equal(contacts.totalCount, 1);
    assert.equal(contacts.items[0].id, record.id);
    await visible('Zapisano kontakt');
    await visible('Maria Zima');
    assert.equal(writes, 1);
    console.log('Owner contact validation 400, single 201 with Location and customer readback passed');

    const editId = grant('contact-edit-fixture').toString().trim();
    assert.match(editId, /^[a-f0-9-]{36}$/);
    const url = base + '/api/contacts/' + editId;
    const basic = url + '/basic-details';
    const local = { headers: { Authorization: await created.request().headerValue('authorization') }, maxRedirects: 0 };
    const values = { lastName: 'Zulu', email: 'office@example.test', phone: '123', jobTitle: 'Manager', isActive: false };
    async function verifyContact(firstName, version, phone) {
      const read = await page.request.get(url, local);
      assert.equal(read.status(), 200);
      const data = await read.json();
      assert.deepEqual(data, {
        ...data, ...values, id: editId, customerId, firstName, version, phone,
        customFields: { region: 'east', restricted: 'sample' },
      });
    }
    await click('Odśwież');
    await click('Otwórz kontakt Karol Zulu');
    const firstName = page.getByLabel('Imię (wymagane)');
    const save = page.getByRole('button', { name: 'Zapisz kontakt' });
    const put = () => page.waitForResponse(r => r.url() === basic && r.request().method() === 'PUT');
    const updates = [];
    page.on('request', r => {
      if (r.method() === 'PUT') updates.push(r.url());
    });
    await click('Edytuj kontakt');
    await firstName.fill('Marek');
    const [renamed, readback] = await Promise.all([
      put(), page.waitForResponse(r => r.url() === url && r.request().method() === 'GET'),
      save.evaluate(button => { button.click(); button.click(); }),
    ]);
    assert.equal(renamed.status(), 200);
    assert.deepEqual(renamed.request().postDataJSON(), { ...values, firstName: 'Marek', expectedVersion: 1 });
    await visible('Kontakt — Marek Zulu');
    await verifyContact('Marek', 2, '123');
    await click('Edytuj kontakt');
    await page.getByLabel('Telefon').fill('');
    const [cleared] = await Promise.all([put(), save.click()]);
    assert.equal(cleared.status(), 200);
    assert.deepEqual(cleared.request().postDataJSON(), { ...values, firstName: 'Marek', expectedVersion: 2, phone: null });
    await visible('Telefon: —');
    await verifyContact('Marek', 3, null);
    await click('Edytuj kontakt');
    await firstName.fill('Szkic');
    const concurrent = await page.request.put(basic, {
      ...local, data: { ...values, firstName: 'Kamil', expectedVersion: 3, phone: null },
    });
    assert.equal(concurrent.status(), 200);
    const [conflict] = await Promise.all([put(), save.click()]);
    assert.equal(conflict.status(), 409);
    await visible('Wczytaj aktualną wersję');
    assert.equal(await firstName.inputValue(), 'Szkic');
    assert.equal(await save.count(), 0);
    await verifyContact('Kamil', 4, null);
    await click('Wczytaj aktualną wersję');
    await save.waitFor();
    assert.equal(await firstName.inputValue(), 'Kamil');
    assert.deepEqual(updates, [basic, basic, basic]);
    console.log('Contact basic PUT preserved optional values, link and custom fields, cleared only phone and handled stale 409');
    await click('Wyloguj się');
    await visible('Zaloguj się, aby');
    await context.close();
    return;
  }
  if (expiry) {
    await page.getByRole('link', { name: 'Szukaj' }).click();
    await page.getByRole('searchbox').fill('Demo');
    await click('Szukaj');
    await page.locator('li strong').waitFor();
    await page.clock.fastForward(360000);
    await visible('Sesja wygasła');
    assert.equal(await page.locator('li').count(), 0);
    assert.equal(await page.getByRole('searchbox').count(), 0);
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
  try {
    await checkPipelines(page, click, visible);
    const endpoint = base + '/api/sales/opportunities';
    const requests = [];
    const track = request => {
      if (request.url().startsWith(base + '/api/')) requests.push([request.method(), request.url()]);
    };
    page.on('request', track);
    const url = (number, status = '') => endpoint + '?page=' + number + '&pageSize=20' + (status ? '&status=' + status : '');
    const [first] = await Promise.all([
      page.waitForResponse(url(1)), page.getByRole('link', { name: 'Szanse sprzedaży', exact: true }).click(),
    ]);
    assert.equal(first.status(), 200);
    assert.match(first.headers()['content-type'], /^application\/json/);
    assert.equal((await first.json()).totalCount, 22);
    const profile = await page.request.get('http://127.0.0.1:5080/api/me', {
      headers: { Authorization: await first.request().headerValue('authorization') }, maxRedirects: 0,
    });
    assert.deepEqual((await profile.json()).permissions, ['sales.opportunities.read']);
    const titles = Array.from({ length: 22 }, (_, index) => 'Demo deal ' + (index + 1));
    const statusFilter = page.getByRole('combobox', { name: 'Status', exact: true });
    const choose = label => () => statusFilter.selectOption({ label });
    async function checkPage(number, total, status, expected) {
      if (total) await visible('Liczba szans: ' + total + ' · Strona ' + number + ' z ' + Math.ceil(total / 20));
      else await visible('Brak szans pasujących do wybranego statusu');
      assert.equal(page.url(), base + '/opportunities');
      assert.equal(await statusFilter.inputValue(), status);
      assert.deepEqual(await page.locator('main li strong').allTextContents(), expected);
      assert.deepEqual(await page.locator('main li span').allTextContents(),
        expected.map(title => title === titles[21] ? 'Wygrana' : 'Otwarta'));
      assert.equal(await page.locator('main li button').count(), expected.length);
      assert.equal(await page.locator('main a, main form').count(), 0);
      assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
    }
    async function loadPage(action, number, total, status, expected) {
      const [response] = await Promise.all([page.waitForResponse(url(number, status)), action()]);
      assert.equal(response.status(), 200);
      const data = await response.json();
      assert.equal(data.totalCount, total);
      assert.deepEqual(data.items.map(item => item.title), expected);
      await checkPage(number, total, status, expected);
      return data.items;
    }
    const nextPage = () => click('Następna');
    await checkPage(1, 22, '', titles.slice(0, 20));
    await loadPage(nextPage, 2, 22, '', titles.slice(20));
    await loadPage(choose('Wygrane'), 1, 1, 'Won', [titles[21]]);
    await loadPage(choose('Przegrane'), 1, 0, 'Lost', []);
    await loadPage(choose('Wszystkie'), 1, 22, '', titles.slice(0, 20));
    await loadPage(choose('Otwarte'), 1, 21, 'Open', titles.slice(0, 20));
    await loadPage(nextPage, 2, 21, 'Open', [titles[20]]);
    const [selected] = await loadPage(() => click('Odśwież'), 2, 21, 'Open', [titles[20]]);
    const detailUrl = endpoint + '/' + selected.id;
    const open = () => click('Otwórz szansę Demo deal 21');
    const [read] = await Promise.all([page.waitForResponse(detailUrl), open()]);
    assert.equal(read.status(), 200);
    const record = await read.json();
    assert.equal(record.id, selected.id);
    await page.getByRole('heading', { name: selected.title, exact: true }).waitFor();
    assert.equal(page.url(), base + '/opportunities');
    assert.equal(await page.locator('main .description').textContent(), 'Demo <b>text</b>');
    assert.equal(await page.locator('main time').textContent(), '22.01.2030');
    assert.equal(await page.locator('main time').getAttribute('datetime'), record.expectedCloseOn);
    assert.equal(await page.locator('main li, main b, main a, main form').count(), 0);
    const text = await page.locator('main').innerText();
    for (const value of [record.id, record.pipelineId, record.stageId]) assert.ok(!text.includes(value));
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
    const foreign = readFileSync(state + '/foreign-opportunity', 'utf8');
    const hidden = await page.request.get(endpoint + '/' + foreign, {
      headers: { Authorization: await read.request().headerValue('authorization') }, maxRedirects: 0,
    });
    assert.equal(hidden.status(), 404);
    await loadPage(() => click('Wróć do szans sprzedaży'), 2, 21, 'Open', [titles[20]]);
    console.log('Opportunity status filter: page reset, wins, isolated empty losses, clear, paging, refresh and return passed');
    grant('deny');
    const [refused] = await Promise.all([page.waitForResponse(detailUrl), open()]);
    assert.equal(refused.status(), 403);
    await visible('Brak uprawnień do odczytu szans sprzedaży');
    assert.equal(await page.locator('main li, main h2, main .description, main time').count(), 0);
    console.log('Opportunity detail, plain text, calendar day, page two return, foreign 404 and revoked 403 passed');
    const [denied] = await Promise.all([page.waitForResponse(url(1)), click('Odśwież')]);
    assert.equal(denied.status(), 403);
    await visible('Brak uprawnień do odczytu szans sprzedaży');
    assert.equal(await page.locator('main li, main nav').count(), 0);
    page.off('request', track);
    assert.deepEqual(requests, [
      url(1), url(2), url(1, 'Won'), url(1, 'Lost'), url(1), url(1, 'Open'), url(2, 'Open'), url(2, 'Open'),
      detailUrl, opportunityOperations, url(2, 'Open'), detailUrl, url(1),
    ].map(path => ['GET', path]));
    console.log('Opportunities read only, two isolated pages, no related requests and revoked 403 passed');
    await checkPipelineScope(page, click, visible);
    await checkOpportunityCreation(page, click, visible);
  } finally {
    grant('allow');
  }
  await Promise.all([customers(200), page.getByRole('link', { name: 'Klienci', exact: true }).click()]);
  await visible('Demo Web');
  grant('contacts-fixture');
  try {
    await checkClosing(page, click, visible);
  } finally {
    grant('allow');
  }
  await Promise.all([customers(200), page.getByRole('link', { name: 'Klienci', exact: true }).click()]);
  await visible('Demo Web');
  grant('contacts-reader');
  try {
    const [list] = await Promise.all([customers(200), click('Odśwież')]);
    const rows = (await list.json()).items;
    const demo = rows.find(row => row.name === 'Demo Web');
    const second = rows.find(row => row.name === 'Second Web');
    const back = () => Promise.all([customers(200), click('Wróć do klientów')]);
    async function contacts(button, customer, number, names) {
      const [response] = await Promise.all([
        page.waitForResponse(r => r.url().startsWith(base + '/api/contacts?')),
        click(button),
      ]);
      assert.equal(response.request().method(), 'GET');
      assert.deepEqual(Object.fromEntries(new URL(response.url()).searchParams),
        { customerId: customer.id, page: String(number), pageSize: '20' });
      if (!names) {
        assert.equal(response.status(), 403);
        await visible('Brak uprawnień do odczytu kontaktów');
        assert.equal(await page.locator('li').count(), 0);
        return;
      }
      assert.equal(response.status(), 200);
      const result = await response.json();
      assert.ok(result.items.every(item => item.customerId === customer.id));
      assert.equal(result.totalCount, customer === demo ? 23 : 1);
      await visible('Liczba kontaktów: ' + result.totalCount + ' · Strona ' + number);
      assert.deepEqual(await page.locator('li strong').allTextContents(), names);
      assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
      return result.items;
    }
    async function openContact(contact, status) {
      const [detail] = await Promise.all([
        page.waitForResponse(r => r.url() === base + '/api/contacts/' + contact.id && r.request().method() === 'GET'),
        click('Otwórz kontakt ' + contact.firstName + ' ' + contact.lastName),
      ]);
      assert.equal(detail.status(), status);
      assert.equal(page.url(), base + '/customers');
      assert.equal(await page.locator('li').count(), 0);
    }
    await contacts('Kontakty klienta Demo Web', demo, 1,
      Array.from({ length: 20 }, (_, i) => 'Anna Test ' + String(i + 1).padStart(2, '0')));
    const names = ['Anna Test 21', 'Maria Zima', 'Kamil Zulu'];
    const pageTwo = await contacts('Następna', demo, 2, names);
    await openContact(pageTwo[1], 200);
    await visible('Kontakt — Maria Zima');
    await visible('maria@example.test');
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
    await click('Edytuj kontakt');
    await visible('Brak uprawnień do edycji kontaktu');
    assert.equal(await page.getByRole('button', { name: 'Zapisz kontakt' }).count(), 0);
    const target = pageTwo[2];
    assert.deepEqual(target.customFields, { region: 'east' });
    const reader = { headers: { Authorization: await list.request().headerValue('authorization') }, maxRedirects: 0 };
    const contactUrl = base + '/api/contacts/' + target.id;
    const rejected = await page.request.put(contactUrl + '/basic-details', { ...reader, data: {
      firstName: 'Denied', lastName: target.lastName, isActive: target.isActive, expectedVersion: target.version,
      email: target.email, phone: target.phone, jobTitle: target.jobTitle,
    } });
    assert.equal(rejected.status(), 403);
    assert.deepEqual(await (await page.request.get(contactUrl, reader)).json(), target);
    console.log('Reader edit blocked by metadata and PUT 403, original contact unchanged');
    await contacts('Wróć do kontaktów', demo, 2, names);
    console.log('Contact detail by ID and return to the same customer on page two passed');
    await back();
    await contacts('Kontakty klienta Second Web', second, 1, ['Jan Drugi']);

    await click('Dodaj kontakt');
    await page.getByLabel('Imię (wymagane)').fill('Jan');
    await page.getByLabel('Nazwisko (wymagane)').fill('Szkic');
    const [denied] = await Promise.all([page.waitForResponse(contactPost), click('Zapisz kontakt')]);
    assert.equal(denied.status(), 403);
    assert.equal(denied.request().postDataJSON().customerId, second.id);
    await visible('Brak uprawnień do dodania kontaktu');
    const [jan] = await contacts('Odśwież', second, 1, ['Jan Drugi']);
    assert.equal(await page.getByLabel('Nazwisko (wymagane)').inputValue(), 'Szkic');
    await click('Anuluj dodawanie');
    console.log('Reader contact creation denied, draft kept and list unchanged');

    // Probe the foreign fixture directly with the same local Reader session.
    const foreign = readFileSync(state + '/foreign-customer', 'utf8');
    const probe = await page.request.get(base + '/api/contacts', {
      params: { customerId: foreign, page: 1, pageSize: 20 }, maxRedirects: 0,
      headers: { Authorization: await list.request().headerValue('authorization') },
    });
    assert.equal(probe.status(), 200);
    assert.deepEqual(await probe.json(), { items: [], totalCount: 0, page: 1, pageSize: 20 });

    grant('allow');
    await openContact(jan, 403);
    await visible('Brak uprawnień do odczytu danych');
    assert.equal(await page.getByText('Jan Drugi').count(), 0);
    await contacts('Wróć do kontaktów', second, 1, null);
    console.log('Revoked contact read denied on detail and return to list');
    await back();
    await visible('Demo Web');
    console.log('Contacts paging at 320px, two customers, foreign tenant and contacts-only revocation passed');
  } finally {
    grant('allow');
  }
  grant('activities-fixture');
  grant('activities-reader');
  try {
    const [list] = await Promise.all([customers(200), click('Odśwież')]);
    const rows = (await list.json()).items;
    const demo = rows.find(row => row.name === 'Demo Web');
    const second = rows.find(row => row.name === 'Second Web');
    const endpoint = base + '/api/activities';
    const back = () => Promise.all([customers(200), click('Wróć do klientów')]);
    const searchEndpoint = endpoint + '/search';
    let listGets = 0;
    async function searchResponse(action, number, filters, status) {
      const [response] = await Promise.all([page.waitForResponse(searchEndpoint), action()]);
      const request = response.request();
      assert.equal(request.method(), 'POST');
      assert.equal(request.url(), searchEndpoint);
      assert.equal(request.headers()['content-type'], 'application/json');
      assert.deepEqual(request.postDataJSON(), { page: number, pageSize: 20, ...filters });
      assert.equal(response.status(), status);
      assert.equal(page.url(), base + '/activities');
      return response;
    }
    async function activities(action, customer, number, filters, total, subjects) {
      let response;
      if (filters.search) {
        assert.equal(customer, null);
        response = await searchResponse(action, number, filters, 200);
      } else {
        [response] = await Promise.all([
          page.waitForResponse(r => r.url().startsWith(endpoint + '?')), action(),
        ]);
        assert.equal(response.request().method(), 'GET');
        assert.deepEqual(Object.fromEntries(new URL(response.url()).searchParams),
          { ...(customer ? { customerId: customer.id } : {}), page: String(number), pageSize: '20', ...filters });
        assert.equal(response.status(), 200);
      }
      const result = await response.json();
      assert.equal(result.totalCount, total);
      if (customer) assert.ok(result.items.every(item => item.customerId === customer.id && !item.contactId));
      assert.deepEqual(result.items.map(item => item.subject), subjects);
      await visible(total ? 'Liczba aktywności: ' + total + ' · Strona ' + number : 'Brak aktywności');
      if (!customer) {
        const text = await page.locator('main').innerText();
        for (const item of result.items) {
          for (const id of [item.customerId, item.contactId]) if (id) assert.ok(!text.includes(id));
        }
        assert.doesNotMatch(text, /Demo Web|Second Web|Anna Test|Foreign task/);
      }
      assert.deepEqual(await page.locator('li strong').allTextContents(), subjects);
      assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
      return result.items;
    }
    const first = Array.from({ length: 20 }, (_, i) => 'Task ' + String(i + 1).padStart(2, '0'));
    const tasks = { kind: 'Task' };
    const select = (name, value) => page.getByRole('combobox', { name }).selectOption(value);
    grant('activities-only');
    const profile = await page.request.get('http://127.0.0.1:5080/api/me', {
      headers: { Authorization: await list.request().headerValue('authorization') }, maxRedirects: 0,
    });
    assert.equal(profile.status(), 200);
    assert.deepEqual((await profile.json()).permissions, ['activities.read']);
    const unexpected = [];
    const standalonePosts = [];
    const completions = [];
    const reopens = [];
    const operations = base + '/api/metadata/entities/activities.activity/operations';
    const activityPuts = [];
    const detailReads = [];
    const checkActivityRequest = r => {
      if (r.method() === 'PUT' && r.url().startsWith(endpoint + '/')) {
        activityPuts.push(r.url());
        return;
      }
      if (r.url() === searchEndpoint && r.method() === 'POST') return;
      if (r.method() === 'GET' && new URL(r.url()).pathname === '/api/activities') {
        listGets++;
        if (new URL(r.url()).searchParams.has('search')) unexpected.push('GET with search');
      }
      if (r.method() === 'GET' && r.url().startsWith(endpoint + '/')) {
        detailReads.push(r.url());
        return;
      }
      if (r.url() === operations && r.method() === 'GET') return;
      if (r.url().startsWith(endpoint + '/') && r.url().endsWith('/reopen') && r.method() === 'POST') {
        reopens.push([r.url(), r.postDataJSON()]);
        return;
      }
      if (r.url().startsWith(endpoint + '/') && r.url().endsWith('/complete') && r.method() === 'POST') {
        completions.push([r.url(), r.postDataJSON()]);
        return;
      }
      if (r.url() === endpoint && r.method() === 'POST') {
        standalonePosts.push(r.postDataJSON());
        return;
      }
      const path = new URL(r.url()).pathname;
      if (path.startsWith('/api/') && (path !== '/api/activities' || r.method() !== 'GET')) unexpected.push(path);
    };
    page.on('request', checkActivityRequest);
    await activities(() => page.getByRole('link', { name: 'Aktywności', exact: true }).click(), null, 1, {}, 24, first);
    assert.equal(page.url(), base + '/activities');
    await visible('10:30 UTC');
    assert.equal(await page.getByRole('button', { name: 'Dodaj aktywność' }).count(), 1);
    const secondPage = ['Task 21', 'Direct note', 'Contact only', 'Second call'];
    const rowsOnTwo = await activities(() => click('Następna'), null, 2, {}, 24, secondPage);
    async function openActivity(row, status = 200) {
      const url = endpoint + '/' + row.id;
      const [read] = await Promise.all([
        page.waitForResponse(r => r.url() === url && r.request().method() === 'GET'),
        click('Otwórz aktywność ' + row.subject),
      ]);
      assert.equal(read.status(), status);
      assert.equal(page.url(), base + '/activities');
      assert.equal(await page.locator('li').count(), 0);
      if (status === 200) {
        await page.getByRole('heading', { name: row.subject, exact: true }).waitFor();
        assert.equal(await page.locator('main a, main img, main form').count(), 0);
        assert.equal(await page.getByRole('button', { name: 'Dodaj aktywność' }).count(), 0);
        for (const id of [row.customerId, row.contactId, row.id]) {
          if (id) assert.ok(!(await page.locator('main').innerText()).includes(id));
        }
      }
    }
    const backToActivities = () => click('Wróć do aktywności');
    await openActivity(rowsOnTwo[1]);
    await visible('Pierwszy wiersz');
    assert.equal(await page.locator('main .description').textContent(), 'Pierwszy wiersz\n<b>Drugi wiersz</b>');
    assert.equal(await page.locator('main b').count(), 0);
    await activities(backToActivities, null, 2, {}, 24, secondPage);
    const phrase = page.getByRole('searchbox', { name: 'Szukaj w aktywnościach' });
    const findActivity = async term => {
      await phrase.fill(term);
      await click('Szukaj');
    };
    const beforeSearch = listGets;
    await page.route(searchEndpoint, route => route.fulfill({ status: 405 }), { times: 1 });
    await searchResponse(() => findActivity('Pierwszy'), 1, { search: 'Pierwszy' }, 405);
    await visible('Wyszukiwanie aktywności jest niedostępne');
    for (const [search, expected] of [
      ['Second call', ['Second call']], ['Pierwszy', ['Direct note']],
      ['pierwszy', []], ['%_', []], ['Foreign task', []],
    ]) {
      await activities(() => findActivity(search), null, 1, { search }, expected.length, expected);
      assert.equal(page.url(), base + '/activities');
    }
    const noteSearch = { search: 'Pierwszy' };
    await activities(() => findActivity(noteSearch.search), null, 1, noteSearch, 1, ['Direct note']);
    await activities(() => click('Odśwież'), null, 1, noteSearch, 1, ['Direct note']);
    grant('deny');
    await searchResponse(() => click('Odśwież'), 1, noteSearch, 403);
    await visible('Brak uprawnień do odczytu aktywności');
    assert.equal(await phrase.count(), 0);
    assert.equal(await page.locator('main li').count(), 0);
    assert.equal(listGets, beforeSearch);
    grant('activities-only');
    await activities(() => click('Odśwież'), null, 1, {}, 24, first);
    assert.equal(await phrase.inputValue(), '');
    await activities(() => findActivity(noteSearch.search), null, 1, noteSearch, 1, ['Direct note']);
    console.log('Activity JSON search, simulated 405, refresh and revoked 403 without GET fallback passed');
    const clearPhrase = () => click('Wyczyść frazę');
    await activities(clearPhrase, null, 1, {}, 24, first);
    await activities(() => click('Następna'), null, 2, {}, 24, secondPage);
    const foreignActivity = readFileSync(state + '/foreign-activity', 'utf8');
    const foreignRead = await page.request.get(endpoint + '/' + foreignActivity, {
      headers: { Authorization: await list.request().headerValue('authorization') }, maxRedirects: 0,
    });
    assert.equal(foreignRead.status(), 404);
    const dueDay = page.getByLabel('Termin do (UTC)', { exact: true });
    const cutoff = { dueBefore: '2030-01-02T23:59:59.999999Z' };
    const throughDay = await activities(() => dueDay.fill('2030-01-02'), null, 1, cutoff, 2, first.slice(0, 2));
    assert.match(throughDay[1].dueAt, /^2030-01-02T23:59:59[.]999999/);
    await activities(() => select('Status', 'Planned'), null, 1, { ...cutoff, status: 'Planned' }, 2, first.slice(0, 2));
    const taskFilters = { ...cutoff, status: 'Planned', kind: 'Task' };
    await activities(() => select('Rodzaj', 'Task'), null, 1, taskFilters, 2, first.slice(0, 2));
    const filtered = { ...taskFilters, search: 'Task 01' };
    await activities(() => findActivity(filtered.search), null, 1, filtered, 1, [first[0]]);
    await openActivity(throughDay[0]);
    await visible('10:30 UTC');
    await activities(backToActivities, null, 1, filtered, 1, [first[0]]);
    assert.equal(await phrase.inputValue(), filtered.search);
    await activities(clearPhrase, null, 1, taskFilters, 2, first.slice(0, 2));
    console.log('Literal activity search by subject and description, case, tenant isolation and combined filters passed');
    assert.equal(await dueDay.inputValue(), '2030-01-02');
    await activities(() => select('Rodzaj', ''), null, 1, { ...cutoff, status: 'Planned' }, 2, first.slice(0, 2));
    await activities(() => select('Status', 'InProgress'), null, 1, { ...cutoff, status: 'InProgress' }, 0, []);
    await activities(() => dueDay.fill(''), null, 1, { status: 'InProgress' }, 2, ['Task 21', 'Direct note']);
    await activities(() => select('Status', ''), null, 1, {}, 24, first);
    console.log('Inclusive UTC last microsecond, next midnight excluded, undated rows, status and clear passed in Warsaw');
    await activities(() => select('Rodzaj', 'Task'), null, 1, tasks, 21, first);
    await activities(() => click('Następna'), null, 2, tasks, 21, ['Task 21']);
    await activities(() => select('Status', 'InProgress'), null, 1,
      { ...tasks, status: 'InProgress' }, 1, ['Task 21']);
    await activities(() => select('Rodzaj', 'Meeting'), null, 1,
      { kind: 'Meeting', status: 'InProgress' }, 0, []);
    await activities(() => select('Rodzaj', 'Note'), null, 1,
      { kind: 'Note', status: 'InProgress' }, 1, ['Direct note']);
    await activities(() => findActivity('Pierwszy'), null, 1,
      { kind: 'Note', status: 'InProgress', search: 'Pierwszy' }, 1, ['Direct note']);
    grant('deny');
    await openActivity(rowsOnTwo[1], 403);
    await visible('Brak uprawnień do odczytu aktywności');
    assert.equal(await phrase.count(), 0);
    assert.equal(await page.locator('main h2, main .description, main li').count(), 0);
    grant('activities-only');
    await activities(() => click('Odśwież'), null, 1, { kind: 'Note', status: 'InProgress' }, 1, ['Direct note']);
    assert.equal(await phrase.inputValue(), '');
    assert.deepEqual(detailReads, [rowsOnTwo[1], throughDay[0], rowsOnTwo[1]].map(row => endpoint + '/' + row.id));
    console.log('Activities-only detail, plain text, page two, three filters, foreign 404 and revoked 403 passed');
    const standalone = { subject: 'Standalone note', kind: 'Note', status: 'Planned', description: null,
      dueAt: '2024-07-01T10:30:00.000Z' };
    const note = page.getByLabel('Temat (wymagany)');
    const submit = page.getByRole('button', { name: 'Zapisz aktywność', exact: true });
    const notePost = () => page.waitForResponse(r => r.url() === endpoint && r.request().method() === 'POST');
    await click('Dodaj aktywność');
    await visible('bez klienta i kontaktu');
    await note.fill(standalone.subject);
    await page.locator('input[type=datetime-local]').fill('2024-07-01T12:30');
    const [refused] = await Promise.all([notePost(), submit.click()]);
    assert.equal(refused.status(), 403);
    await visible('Brak uprawnień do dodania aktywności');
    assert.equal(await note.inputValue(), standalone.subject);
    assert.deepEqual(standalonePosts, [standalone]);
    const local = {
      headers: { Authorization: await refused.request().headerValue('authorization') }, maxRedirects: 0,
    };
    const unchanged = await page.request.get(endpoint, { ...local, params: { kind: 'Note', status: 'Planned' } });
    assert.equal(unchanged.status(), 200);
    assert.deepEqual((await unchanged.json()).items.map(item => item.subject), ['Contact only']);

    grant('activities-without-customer');
    const permissions = await page.request.get('http://127.0.0.1:5080/api/me', local);
    assert.equal(permissions.status(), 200);
    assert.deepEqual((await permissions.json()).permissions.sort(), ['activities.create', 'activities.read']);
    const [savedNote] = await Promise.all([notePost(), activities(() =>
      submit.evaluate(button => { button.click(); button.click(); }), null, 1,
      { kind: 'Note', status: 'InProgress' }, 1, ['Direct note'])]);
    assert.equal(savedNote.status(), 201);
    const newNote = await savedNote.json();
    assert.equal(savedNote.headers().location, '/api/activities/' + newNote.id);
    assert.equal(newNote.customerId, null);
    assert.equal(newNote.contactId, null);
    assert.equal(Date.parse(newNote.dueAt), Date.parse(standalone.dueAt));
    await visible('Wybrane filtry ukrywają nową aktywność');
    const notes = await activities(() => select('Status', 'Planned'), null, 1,
      { kind: 'Note', status: 'Planned' }, 2, [standalone.subject, 'Contact only']);
    assert.equal(notes[0].id, newNote.id);
    assert.equal(notes[0].customerId, null);
    assert.equal(notes[0].contactId, null);
    assert.equal(await page.getByText('Wybrane filtry ukrywają', { exact: false }).count(), 0);
    assert.deepEqual(standalonePosts, [standalone, standalone]);
    console.log('Standalone activity 403 without write, retained draft, create/read only, one unlinked 201 and filtered readback passed');

    const planned = { kind: 'Task', status: 'Planned' };
    const task = { ...standalone, ...planned, subject: 'Standalone task', description: 'Check invoice' };
    await click('Dodaj aktywność');
    await select('Typ aktywności', 'Task');
    await note.fill(task.subject);
    await page.getByLabel('Opis', { exact: true }).fill(task.description);
    await page.locator('input[type=datetime-local]').fill('2024-07-01T12:30');
    const [createdTask] = await Promise.all([notePost(), activities(() => submit.click(), null, 1,
      { kind: 'Note', status: 'Planned' }, 2, [standalone.subject, 'Contact only'])]);
    assert.equal(createdTask.status(), 201);
    assert.deepEqual(standalonePosts, [standalone, standalone, task]);
    const newTask = await createdTask.json();
    assert.equal(newTask.customerId, null);
    assert.equal(newTask.contactId, null);
    assert.equal(Date.parse(newTask.dueAt), Date.parse(task.dueAt));
    const completeButton = name => page.getByRole('button', { name: 'Oznacz jako ukończone: ' + name, exact: true });
    const completion = id => endpoint + '/' + id + '/complete';
    const taskRows = name => [name, ...first.slice(0, 19)];
    const [metadata] = await Promise.all([
      page.waitForResponse(r => r.url() === operations),
      activities(() => select('Rodzaj', 'Task'), null, 1, planned, 21, taskRows(task.subject)),
    ]);
    assert.equal((await metadata.json()).operations.find(op => op.key === 'complete').isGranted, false);
    assert.equal(await completeButton(task.subject).count(), 0);

    grant('activities-completer');
    const updater = await page.request.get('http://127.0.0.1:5080/api/me', local);
    assert.deepEqual((await updater.json()).permissions.sort(), ['activities.read', 'activities.update']);
    await activities(() => click('Odśwież'), null, 1, planned, 21, taskRows(task.subject));
    const throughJanuary = { dueBefore: '2030-01-31T23:59:59.999999Z' };
    await activities(() => dueDay.fill('2030-01-31'), null, 1, { ...planned, ...throughJanuary }, 21, taskRows(task.subject));
    const [done] = await Promise.all([
      page.waitForResponse(r => r.url() === completion(newTask.id)),
      activities(() => completeButton(task.subject).evaluate(b => { b.click(); b.click(); }), null, 1, { ...planned, ...throughJanuary }, 20, first),
    ]);
    assert.equal(done.status(), 200);
    await visible('Oznaczono zadanie jako ukończone');
    assert.deepEqual(completions, [[completion(newTask.id), { expectedVersion: newTask.version }]]);
    const [finished] = await activities(() => select('Status', 'Completed'), null, 1,
      { kind: 'Task', status: 'Completed', ...throughJanuary }, 1, [task.subject]);
    assert.equal(await dueDay.inputValue(), '2030-01-31');
    await activities(() => dueDay.fill(''), null, 1, { kind: 'Task', status: 'Completed' }, 1, [task.subject]);
    assert.equal(finished.id, newTask.id);
    assert.equal(finished.version, newTask.version + 1);
    assert.equal(finished.status, 'Completed');
    assert.ok(Number.isFinite(Date.parse(finished.completedAt)));
    assert.equal(finished.dueAt, newTask.dueAt);
    assert.equal(finished.customerId, null);
    assert.equal(finished.contactId, null);
    await visible('10:30 UTC');
    assert.equal(await completeButton(task.subject).count(), 0);
    console.log('Standalone task created and completed once without customer access, Planned refresh and Completed deadline passed');

    // Simulate a competing writer on a separate disposable task.
    grant('activities-without-customer');
    const setup = await page.request.post(endpoint, { ...local, data: { ...task, subject: 'Concurrent task' } });
    assert.equal(setup.status(), 201);
    const other = await setup.json();
    grant('activities-completer');
    await activities(() => select('Status', 'Planned'), null, 1, planned, 21, taskRows(other.subject));
    await completeButton(other.subject).waitFor();
    grant('activities-only');
    await completeButton(other.subject).click();
    await visible('Brak uprawnień do ukończenia zadania');
    grant('activities-completer');
    await activities(() => click('Odśwież'), null, 1, planned, 21, taskRows(other.subject));
    await completeButton(other.subject).waitFor();
    const version = { expectedVersion: other.version };
    const winner = await page.request.post(completion(other.id), { ...local, data: version });
    assert.equal(winner.status(), 200);
    const [stale] = await Promise.all([
      page.waitForResponse(r => r.url() === completion(other.id)), completeButton(other.subject).click(),
    ]);
    assert.equal(stale.status(), 409);
    await visible('Odśwież listę i sprawdź aktualny stan zadania');
    assert.equal(await completeButton(other.subject).count(), 0);
    await activities(() => click('Odśwież'), null, 1, planned, 20, first);
    assert.deepEqual(completions.slice(1), [[completion(other.id), version], [completion(other.id), version]]);
    console.log('Task completion revoked 403, concurrent 409 and manual review without retry passed');

    const reopenButton = name => page.getByRole('button', { name: 'Otwórz ponownie: ' + name, exact: true });
    const reopenUrl = id => endpoint + '/' + id + '/reopen';
    const completedFilter = { kind: 'Task', status: 'Completed', ...throughJanuary };
    await activities(() => dueDay.fill('2030-01-31'), null, 1, { ...planned, ...throughJanuary }, 20, first);
    const [, concurrent] = await activities(() => select('Status', 'Completed'), null, 1,
      completedFilter, 2, [task.subject, other.subject]);
    await reopenButton(other.subject).waitFor();
    grant('activities-only');
    await reopenButton(other.subject).click();
    await visible('Brak uprawnień do ponownego otwarcia zadania');
    grant('activities-completer');
    await activities(() => click('Odśwież'), null, 1, completedFilter, 2, [task.subject, other.subject]);
    const [reopened] = await Promise.all([
      page.waitForResponse(r => r.url() === reopenUrl(finished.id)),
      activities(() => reopenButton(task.subject).evaluate(b => { b.click(); b.click(); }), null, 1,
        completedFilter, 1, [other.subject]),
    ]);
    assert.equal(reopened.status(), 200);
    await visible('Ponownie otwarto zadanie');
    assert.equal(await dueDay.inputValue(), '2030-01-31');
    await reopenButton(other.subject).waitFor();
    const staleVersion = { expectedVersion: concurrent.version };
    const competing = await page.request.post(reopenUrl(other.id), { ...local, data: staleVersion });
    assert.equal(competing.status(), 200);
    const [lost] = await Promise.all([
      page.waitForResponse(r => r.url() === reopenUrl(other.id)), reopenButton(other.subject).click(),
    ]);
    assert.equal(lost.status(), 409);
    await visible('Odśwież listę i sprawdź aktualny stan zadania');
    assert.equal(await reopenButton(other.subject).count(), 0);
    await activities(() => click('Odśwież'), null, 1, completedFilter, 0, []);
    const [restored] = await activities(() => select('Status', 'Planned'), null, 1,
      { ...planned, ...throughJanuary }, 22, [task.subject, other.subject, ...first.slice(0, 18)]);
    assert.equal(restored.id, finished.id);
    assert.equal(restored.status, 'Planned');
    assert.equal(restored.version, finished.version + 1);
    assert.equal(restored.completedAt, null);
    assert.equal(restored.description, task.description);
    assert.equal(restored.dueAt, newTask.dueAt);
    assert.deepEqual(reopens, [[reopenUrl(other.id), staleVersion],
      [reopenUrl(finished.id), { expectedVersion: finished.version }], [reopenUrl(other.id), staleVersion]]);
    console.log('Reopen once without customer access, preserved description and deadline, cleared stamp, revoked 403 and stale 409 passed');

    const target = throughDay[1];
    const readUrl = endpoint + '/' + target.id;
    const putUrl = readUrl + '/basic-details';
    const editActivity = () => click('Edytuj aktywność');
    const editor = page.locator('app-activity-edit');
    const title = editor.getByLabel('Temat (wymagany)');
    const saveChanges = editor.getByRole('button', { name: 'Zapisz zmiany' });
    async function editRequest(status, expected) {
      const [response] = await Promise.all([
        page.waitForResponse(putUrl), saveChanges.evaluate(b => { b.click(); b.click(); }),
      ]);
      assert.equal(response.status(), status);
      assert.deepEqual(response.request().postDataJSON(), expected);
    }
    async function readAfter(action) {
      const [response] = await Promise.all([page.waitForResponse(readUrl), action()]);
      assert.equal(response.status(), 200);
      const data = await response.json();
      assert.equal(data.id, target.id);
      assert.equal(data.customerId, demo.id);
      assert.equal(data.status, 'Planned');
      assert.equal(data.kind, 'Task');
      assert.deepEqual(data.customFields, { marker: 'retain' });
      await page.getByRole('heading', { name: data.subject, exact: true }).waitFor();
      assert.ok(!(await page.locator('main').innerText()).includes('retain'));
      return data;
    }
    const before = await readAfter(() => openActivity(target));
    assert.match(before.dueAt, /59[.]999999/);
    assert.equal(before.description, 'Preserved text');
    await editActivity();
    const renamed = { subject: 'Edited task', description: before.description, dueAt: before.dueAt,
      expectedVersion: before.version };
    await title.fill(renamed.subject);
    grant('activities-only');
    await editRequest(403, renamed);
    await visible('Brak uprawnień do edycji aktywności');
    assert.equal(await title.inputValue(), renamed.subject);
    grant('activities-completer');
    const after = await readAfter(() => editRequest(200, renamed));
    assert.equal(after.subject, renamed.subject);
    assert.equal(after.description, before.description);
    assert.equal(after.dueAt, before.dueAt);
    await editActivity();
    await title.fill('Stale draft');
    const concurrentEdit = { ...renamed, expectedVersion: after.version };
    const rival = await page.request.put(putUrl, { ...local, data: concurrentEdit });
    assert.equal(rival.status(), 200);
    await editRequest(409, { ...concurrentEdit, subject: 'Stale draft' });
    await visible('Konflikt wersji');
    assert.equal(await title.inputValue(), 'Stale draft');
    assert.equal(await saveChanges.count(), 0);
    const fresh = await readAfter(() => click('Odrzuć szkic i odśwież'));
    assert.equal(fresh.subject, renamed.subject);
    await editActivity();
    await title.fill(before.subject);
    await editor.locator('textarea').fill('');
    await editor.locator('input[type=datetime-local]').fill('2030-01-02T14:15');
    const revised = { subject: before.subject, description: null, dueAt: '2030-01-02T13:15:00.000Z',
      expectedVersion: fresh.version };
    const finalEdit = await readAfter(() => editRequest(200, revised));
    assert.equal(finalEdit.description, null);
    assert.equal(Date.parse(finalEdit.dueAt), Date.parse(revised.dueAt));
    assert.deepEqual(activityPuts, Array(4).fill(putUrl));
    await activities(backToActivities, null, 1, { ...planned, ...throughJanuary }, 22,
      [task.subject, other.subject, ...first.slice(0, 18)]);
    console.log('Activity basic details: precise deadline, linked data, custom field, 403, 409, explicit reload and clear passed');
    grant('deny');
    const [revoked] = await Promise.all([
      page.waitForResponse(r => r.url().startsWith(endpoint + '?')), click('Odśwież'),
    ]);
    assert.equal(revoked.status(), 403);
    await visible('Brak uprawnień do odczytu aktywności');
    assert.equal(await page.locator('li').count(), 0);
    page.off('request', checkActivityRequest);
    assert.deepEqual(unexpected, []);
    console.log('Activities-only directory, tenant isolation, no linked requests, UTC, filters, empty and revoked 403 passed');

    grant('contact-activities-reader');
    const contactWrites = [];
    const customerReads = [];
    const trackContactActivity = r => {
      if (r.url() === endpoint && r.method() === 'POST') contactWrites.push(r.postDataJSON());
      if (r.url().startsWith(base + '/api/customers')) customerReads.push(r.method());
    };
    page.on('request', trackContactActivity);
    await page.getByRole('link', { name: 'Kontakty', exact: true }).click();
    const [contactRead] = await Promise.all([
      page.waitForResponse(r => r.url().startsWith(base + '/api/contacts/')), click('Otwórz kontakt Jan Drugi'),
    ]);
    assert.equal(contactRead.status(), 200);
    const jan = await contactRead.json();
    assert.equal(jan.customerId, second.id);
    const contactListUrl = endpoint + '?contactId=' + jan.id + '&page=1&pageSize=20';
    const [initial] = await Promise.all([page.waitForResponse(contactListUrl), click('Aktywności kontaktu')]);
    assert.equal((await initial.json()).totalCount, 0);
    const linkedNote = { subject: 'Contact note', description: null, kind: 'Note', status: 'Planned',
      dueAt: null, contactId: jan.id };
    await click('Dodaj aktywność');
    await note.fill(linkedNote.subject);
    const [forbidden] = await Promise.all([notePost(), submit.click()]);
    assert.equal(forbidden.status(), 403);
    await visible('Brak uprawnień do dodania aktywności');
    assert.equal(await note.inputValue(), linkedNote.subject);
    assert.deepEqual(contactWrites, [linkedNote]);

    grant('contact-activity-creator');
    const creator = await page.request.get('http://127.0.0.1:5080/api/me', local);
    assert.deepEqual((await creator.json()).permissions.sort(), ['activities.create', 'contacts.read']);
    const [posted, deniedList] = await Promise.all([
      notePost(), page.waitForResponse(contactListUrl), submit.evaluate(button => { button.click(); button.click(); }),
    ]);
    assert.equal(posted.status(), 201);
    const linked = await posted.json();
    assert.equal(linked.contactId, jan.id);
    assert.equal(linked.customerId, null);
    assert.equal(deniedList.status(), 403);
    await visible('Brak uprawnień do odczytu aktywności');
    await visible('Zapisano aktywność');
    await visible('Kontakt — Jan Drugi');
    assert.equal(await submit.count(), 0);
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
    grant('contact-activities-reader');
    await click('Wróć do kontaktu');
    const [readback] = await Promise.all([page.waitForResponse(contactListUrl), click('Aktywności kontaktu')]);
    const storedNote = await readback.json();
    assert.equal(storedNote.totalCount, 1);
    assert.equal(storedNote.items[0].id, linked.id);
    assert.equal(storedNote.items[0].contactId, jan.id);
    assert.equal(storedNote.items[0].customerId, null);
    await visible(linkedNote.subject);
    page.off('request', trackContactActivity);
    assert.deepEqual(customerReads, []);
    assert.deepEqual(contactWrites, [linkedNote, linkedNote]);
    console.log('Contact activity: refused draft, single linked 201, denied list, independent readback without customers passed');

    grant('activities-reader');
    await Promise.all([customers(200), page.getByRole('link', { name: 'Klienci', exact: true }).click()]);
    await visible('Demo Web');

    await activities(() => click('Aktywności klienta Demo Web'), demo, 1, {}, 22, first);
    assert.equal(await dueDay.count(), 0);
    assert.equal(await page.getByRole('button', { name: /^Otwórz aktywność/ }).count(), 0);
    await visible('10:30 UTC');
    await activities(() => click('Następna'), demo, 2, {}, 22, ['Task 21', 'Direct note']);
    assert.equal(await page.locator('time').count(), 1);
    await activities(() => select('Rodzaj', 'Task'), demo, 1, tasks, 21, first);
    await activities(() => click('Następna'), demo, 2, tasks, 21, ['Task 21']);
    await activities(() => select('Status', 'InProgress'), demo, 1,
      { ...tasks, status: 'InProgress' }, 1, ['Task 21']);
    await back();
    await activities(() => click('Aktywności klienta Second Web'), second, 1, {}, 1, ['Second call']);
    assert.equal(await phrase.count(), 0);
    const probe = await page.request.get(endpoint, {
      params: { customerId: readFileSync(state + '/foreign-customer', 'utf8'), page: 1, pageSize: 20 },
      maxRedirects: 0, headers: { Authorization: await list.request().headerValue('authorization') },
    });
    assert.equal(probe.status(), 200);
    assert.deepEqual(await probe.json(), { items: [], totalCount: 0, page: 1, pageSize: 20 });
    const calls = { kind: 'Call' };
    await activities(() => select('Rodzaj', 'Call'), second, 1, calls, 1, ['Second call']);
    const post = () => page.waitForResponse(r => r.url() === endpoint && r.request().method() === 'POST');
    const subject = page.getByLabel('Temat (wymagany)');
    const save = () => click('Zapisz aktywność');
    await click('Dodaj aktywność');
    await subject.fill('Quick task');
    await select('Typ aktywności', 'Task');
    await select('Stan początkowy', 'InProgress');
    await page.getByLabel('Opis', { exact: true }).fill('Call back');
    const deadline = page.locator('input[type=datetime-local]');
    await deadline.fill('2024-03-31T02:30');
    await save();
    await visible('Podaj poprawną datę');
    await deadline.fill('2024-07-01T12:30');
    const [noCreate] = await Promise.all([post(), save()]);
    assert.equal(noCreate.status(), 403);
    await visible('Brak uprawnień do dodania aktywności');
    assert.equal(await subject.inputValue(), 'Quick task');
    const payload = { customerId: second.id, subject: 'Quick task', description: 'Call back',
      kind: 'Task', status: 'InProgress', dueAt: '2024-07-01T10:30:00.000Z' };
    assert.deepEqual(noCreate.request().postDataJSON(), payload);
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
    grant('activities-without-customer');
    const noLink = await page.request.post(endpoint, {
      headers: { Authorization: await list.request().headerValue('authorization') },
      maxRedirects: 0, data: payload,
    });
    assert.equal(noLink.status(), 403);
    console.log('Separate activity create and customer read denials passed');

    grant('activities-writer');
    const writes = [];
    const countWrites = request => {
      if (request.url() === endpoint && request.method() === 'POST') writes.push(request);
    };
    page.on('request', countWrites);
    const [created] = await Promise.all([post(), activities(() =>
      page.getByRole('button', { name: 'Zapisz aktywność' }).evaluate(button => {
        button.click();
        button.click();
      }), second, 1, calls, 1, ['Second call'])]);
    assert.equal(created.status(), 201);
    const record = await created.json();
    assert.equal(created.headers().location, '/api/activities/' + record.id);
    assert.deepEqual(created.request().postDataJSON(), payload);
    assert.equal(Date.parse(record.dueAt), Date.parse(payload.dueAt));
    await visible('Zapisano aktywność');
    await activities(() => select('Rodzaj', ''), second, 1, {}, 2, ['Quick task', 'Second call']);
    page.off('request', countWrites);
    assert.equal(writes.length, 1);
    console.log('Single POST, 201 Location, Warsaw to UTC and filtered refresh passed at 320px');

    grant('contact-activity-fixture');
    grant('required-activity-field');
    await click('Dodaj aktywność');
    await subject.fill('Note draft');
    const [invalid] = await Promise.all([post(), save()]);
    assert.equal(invalid.status(), 400);
    assert.deepEqual(invalid.request().postDataJSON(), { customerId: second.id, subject: 'Note draft',
      description: null, dueAt: null, kind: 'Note', status: 'Planned' });
    await visible('Firma wymaga pól dodatkowych');
    assert.equal(await subject.inputValue(), 'Note draft');
    await click('Anuluj dodawanie');
    console.log('Required activity field 400 and retained note draft passed');
    grant('allow');
    const [denied] = await Promise.all([
      page.waitForResponse(r => r.url().startsWith(endpoint + '?')), click('Odśwież'),
    ]);
    assert.equal(denied.status(), 403);
    await visible('Brak uprawnień do odczytu aktywności');
    assert.equal(await page.locator('li').count(), 0);
    await back();
    await visible('Demo Web');
    console.log('Activities at 320px, two page resets, UTC, direct links, tenant isolation and 403 passed');
  } finally {
    grant('allow');
  }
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
  const endpoint = base + '/api/customers';
  async function operation(method, path, code, button) {
    const [result] = await Promise.all([
      page.waitForResponse(r => r.url() === endpoint + path && r.request().method() === method),
      click(button),
    ]);
    assert.equal(result.status(), code);
    return result;
  }
  await click('Dodaj klienta');
  const form = page.locator('form');
  const name = form.getByLabel('Nazwa');
  await name.fill('Paging 23');
  await form.getByLabel('Status').selectOption('Inactive');
  await form.getByLabel('Telefon').fill('123456789');
  await operation('POST', '', 403, 'Zapisz');
  await visible('Brak uprawnień');
  console.log('Reader cannot create customers');
  grant('writer-fixture');
  try {
    await form.getByLabel('E-mail').fill('invalid');
    await operation('POST', '', 400, 'Zapisz');
    await visible('Sprawdź dane klienta');
    await form.getByLabel('E-mail').fill('test@example.test');
    const created = await (await operation('POST', '', 201, 'Zapisz')).json();
    const path = '/' + created.id;
    const basicPath = path + '/basic-details';
    const read = await operation('GET', path, 200, 'Edytuj Paging 23');
    const detail = await read.json();
    // Second client on this disposable loopback API only. Never log or persist the token.
    const local = {
      headers: { Authorization: await read.request().headerValue('authorization') },
      maxRedirects: 0,
    };
    await name.fill('Paging 24');
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
    const other = await page.request.put(endpoint + basicPath, { ...local, data: {
      name: 'Paging 23B', email: detail.email, phone: detail.phone,
      status: detail.status, expectedVersion: detail.version,
    } });
    assert.equal(other.status(), 200);
    const stale = await operation('PUT', basicPath, 409, 'Zapisz');
    assert.equal(stale.request().postDataJSON().expectedVersion, detail.version);
    await visible('Wczytaj aktualną wersję');
    assert.equal(await name.inputValue(), 'Paging 24');
    assert.equal(await form.getByRole('button', { name: 'Zapisz' }).count(), 0);
    const fresh = await (await operation('GET', path, 200, 'Wczytaj aktualną wersję')).json();
    assert.equal(fresh.version, detail.version + 1);
    await form.getByRole('button', { name: 'Zapisz' }).waitFor();
    assert.equal(await name.inputValue(), 'Paging 23B');
    console.log('Concurrent update, stale PUT 409, retained draft and explicit reload passed');
    await name.fill('Paging 24');
    const update = await operation('PUT', basicPath, 200, 'Zapisz');
    assert.deepEqual(update.request().postDataJSON(), {
      name: 'Paging 24', email: 'test@example.test', phone: '123456789',
      status: 'Inactive', expectedVersion: fresh.version,
    });
    assert.equal((await update.json()).version, fresh.version + 1);
    await visible('Paging 24');
    console.log('API validation 400, create 201, detail 200 and versioned update 200 passed at 320px');

    const hiddenId = grant('hidden-fixture').toString().trim();
    assert.match(hiddenId, /^[a-f0-9-]{36}$/);
    await Promise.all([customers(200), click('Odśwież')]);
    const fixturePath = '/' + hiddenId;
    const basic = fixturePath + '/basic-details';
    const redacted = { visible: 'visible-value' };
    const both = { ...redacted, probe: 'restricted-value' };
    async function readFixture() {
      const result = await page.request.get(endpoint + fixturePath, local);
      assert.equal(result.status(), 200);
      return result.json();
    }
    const hidden = await (await operation('GET', fixturePath, 200, 'Edytuj Paging 25')).json();
    assert.deepEqual(hidden.customFields, redacted);
    await name.fill('Paging 26');
    assert.ok(!(await form.innerText()).includes(redacted.visible));
    grant('field-reader-fixture');
    const revealed = await readFixture();
    assert.equal(revealed.version, hidden.version);
    assert.deepEqual(revealed.customFields, both);
    const saved = await operation('PUT', basic, 200, 'Zapisz');
    const payload = saved.request().postDataJSON();
    assert.deepEqual(payload, {
      name: 'Paging 26', email: null, phone: null, status: 'Inactive', expectedVersion: hidden.version,
    });
    assert.deepEqual((await saved.json()).customFields, both);
    const winner = await readFixture();
    assert.equal(winner.version, hidden.version + 1);
    assert.equal(winner.name, 'Paging 26');
    assert.deepEqual(winner.customFields, both);
    const conflict = await page.request.put(endpoint + basic, {
      ...local, data: { ...payload, name: 'Stale edit' },
    });
    assert.equal(conflict.status(), 409);
    assert.deepEqual(await readFixture(), winner);

    // Revoke field access after the next detail GET. The PUT result must reflect current access.
    const reopened = await (await operation('GET', fixturePath, 200, 'Edytuj Paging 26')).json();
    assert.deepEqual(reopened.customFields, both);
    await name.fill('Paging 27');
    assert.ok(!(await form.innerText()).includes(both.probe));
    grant('writer-fixture');
    const restricted = await readFixture();
    assert.equal(restricted.version, winner.version);
    assert.deepEqual(restricted.customFields, redacted);
    const edited = await (await operation('PUT', basic, 200, 'Zapisz')).json();
    assert.deepEqual(edited.customFields, redacted);
    await visible('Paging 27');
    grant('field-reader-fixture');
    const stored = await readFixture();
    assert.equal(stored.name, 'Paging 27');
    assert.equal(stored.version, winner.version + 1);
    assert.deepEqual(stored.customFields, both);
    console.log('Basic edits preserved both fields across grant and revocation, redacted PUT and stale 409 passed');
  } finally {
    grant('allow');
  }
  grant('search-fixture');
  try {
    await page.getByRole('link', { name: 'Szukaj' }).click();
    const query = page.getByRole('searchbox');
    const next = page.getByRole('button', { name: 'Następna strona' });
    async function find(term, cursor = null) {
      if (!cursor) await query.fill(term);
      const [response] = await Promise.all([
        page.waitForResponse(r => r.url() === base + '/api/search'),
        cursor ? next.click() : click('Szukaj'),
      ]);
      assert.equal(response.status(), 200);
      assert.equal(response.request().method(), 'POST');
      assert.deepEqual(response.request().postDataJSON(), { term, limit: 20, cursor });
      const result = await response.json();
      assert.deepEqual(Object.keys(result).sort(), ['items', 'nextCursor']);
      if (result.items.length) await page.locator('li strong').first().waitFor();
      else await visible('Brak wyników');
      assert.deepEqual(await page.locator('li strong').allTextContents(), result.items.map(item => item.label));
      assert.equal(await next.count(), result.nextCursor === null ? 0 : 1);
      assert.equal(page.url(), base + '/search');
      return result;
    }
    async function open(hit, code) {
      const contact = hit.kind === 'Contact';
      const url = base + (contact ? '/api/contacts/' : '/api/customers/') + hit.id;
      const [response] = await Promise.all([
        page.waitForResponse(r => r.url() === url && r.request().method() === 'GET'),
        click('Otwórz ' + (contact ? 'Kontakt ' : 'Klient ') + hit.label),
      ]);
      assert.equal(response.status(), code);
      assert.equal(await page.locator('li').count(), 0);
    }
    await query.fill('Ł');
    assert.ok(await page.getByRole('button', { name: 'Szukaj', exact: true }).isDisabled());
    const customersOnly = await find('Serwis');
    assert.deepEqual(customersOnly.items.map(x => x.kind), ['Customer']);
    await open(customersOnly.items[0], 200);
    await visible('office@example.test');
    assert.deepEqual((await find('Łódź')).items.map(x => x.label), ['Łódź Serwis']);
    for (const term of ['łódź', 'lodz']) assert.deepEqual((await find(term)).items, []);
    console.log('Literal name matching and customer-only detail passed');

    grant('contacts-reader');
    assert.deepEqual((await find('Foreign')).items, []);
    assert.deepEqual((await find('Serwis')).items.map(x => x.kind), ['Customer', 'Contact']);
    const first = await find('Anna Test');
    assert.equal(first.items.length, 20);
    assert.ok(first.nextCursor);
    const last = await find('Anna Test', first.nextCursor);
    assert.equal(last.items.length, 1);
    assert.equal(last.nextCursor, null);
    assert.equal(new Set([...first.items, ...last.items].map(x => x.id)).size, 21);
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
    console.log('Search tenant isolation and cursor paging passed at 320px');

    grant('contacts-only');
    const contactsOnly = await find('Serwis');
    assert.deepEqual(contactsOnly.items.map(x => x.kind), ['Contact']);
    await open(contactsOnly.items[0], 200);
    await visible('ewa@example.test');
    assert.equal(await page.getByRole('button', { name: 'Edytuj kontakt' }).count(), 0);
    await find('Serwis');
    grant('deny');
    await open(contactsOnly.items[0], 403);
    await visible('Brak uprawnień');
    assert.equal(await query.inputValue(), '');
    assert.deepEqual((await find('Serwis')).items, []);
    console.log('Contact detail without customer access and same-session revocation passed');

    grant('contacts-only');
    const activityReads = [];
    const unexpected = [];
    const posts = [];
    const puts = [];
    page.on('request', r => {
      const path = new URL(r.url()).pathname;
      if (r.url() === base + '/api/contacts' && r.method() === 'POST') {
        posts.push(r.postDataJSON());
      } else if (path === '/api/activities' && r.method() === 'GET') {
        activityReads.push(new URL(r.url()).searchParams.get('contactId'));
      } else if (r.method() === 'PUT') {
        puts.push(r.url());
      } else if (r.method() === 'GET' && path === '/api/metadata/entities/contacts.contact/operations') {
        return;
      } else if (path.startsWith('/api/') && (!path.startsWith('/api/contacts') || r.method() !== 'GET')) {
        unexpected.push(path);
      }
    });
    async function directory(action, number, code = 200, total = 26) {
      const [response] = await Promise.all([
        page.waitForResponse(r => r.url().startsWith(base + '/api/contacts?')), action(),
      ]);
      assert.equal(response.status(), code);
      assert.deepEqual(Object.fromEntries(new URL(response.url()).searchParams),
        { page: String(number), pageSize: '20' });
      if (code === 403) {
        await visible('Brak uprawnień do odczytu kontaktów');
        assert.equal(await page.locator('li').count(), 0);
        return;
      }
      const result = await response.json();
      assert.equal(result.totalCount, total);
      await visible('Liczba kontaktów: ' + total + ' · Strona ' + number);
      assert.equal(page.url(), base + '/contacts');
      assert.deepEqual(await page.locator('li strong').allTextContents(),
        result.items.map(item => item.firstName + ' ' + item.lastName));
      assert.equal(await page.getByRole('button', { name: /^(Dodaj kontakt|Anuluj dodawanie)$/ }).count(), 1);
      return result.items;
    }
    const firstPage = await directory(() => page.getByRole('link', { name: 'Kontakty', exact: true }).click(), 1);
    const secondPage = await directory(() => click('Następna'), 2);
    const all = [...firstPage, ...secondPage];
    assert.equal(new Set(all.map(item => item.id)).size, 26);
    assert.ok(all.every(item => item.firstName !== 'Foreign'));
    for (const name of ['Maria Zima', 'Iga Zwolna']) {
      const row = secondPage.find(item => item.firstName + ' ' + item.lastName === name);
      assert.equal(Boolean(row.customerId), name === 'Maria Zima');
      if (name === 'Maria Zima') grant('contact-activities-reader');
      const [detail] = await Promise.all([
        page.waitForResponse(r => r.url() === base + '/api/contacts/' + row.id),
        click('Otwórz kontakt ' + name),
      ]);
      assert.equal(detail.status(), 200);
      await visible('Kontakt — ' + name);
      await visible(row.email);
      assert.equal(await page.getByRole('button', { name: 'Edytuj kontakt' }).count(), row.customerId === null ? 1 : 0);
      if (name === 'Maria Zima') {
        const profile = await page.request.get('http://127.0.0.1:5080/api/me', {
          headers: { Authorization: await detail.request().headerValue('authorization') }, maxRedirects: 0,
        });
        assert.deepEqual((await profile.json()).permissions.sort(), ['activities.read', 'contacts.read']);
        assert.equal(activityReads.length, 0);
        const expected = Array.from({ length: 20 }, (_, i) => 'Linked ' + String(i + 1).padStart(2, '0'));
        async function linked(action, number, filters, total, subjects) {
          const [response] = await Promise.all([
            page.waitForResponse(r => r.url().startsWith(base + '/api/activities?')), action(),
          ]);
          assert.deepEqual(Object.fromEntries(new URL(response.url()).searchParams),
            { contactId: row.id, page: String(number), pageSize: '20', ...filters });
          if (response.status() === 403) {
            assert.equal(total, null);
            await visible('Brak uprawnień do odczytu aktywności');
            assert.equal(await page.locator('main li').count(), 0);
            return;
          }
          assert.equal(response.status(), 200);
          const result = await response.json();
          assert.equal(result.totalCount, total);
          assert.ok(result.items.every(item => item.contactId === row.id && item.customerId === null));
          await visible('Liczba aktywności: ' + total + ' · Strona ' + number);
          assert.deepEqual(await page.locator('li strong').allTextContents(), subjects);
          assert.equal(await page.locator('main li button, main form, app-activity-edit').count(), 0);
          const text = await page.locator('main').innerText();
          for (const hidden of [row.id, row.customerId, 'Demo Web', 'Contact only', 'Foreign task', 'Direct note']) {
            assert.ok(!text.includes(hidden));
          }
          assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
        }
        const filter = (name, value) => page.getByRole('combobox', { name }).selectOption(value);
        await linked(() => click('Aktywności kontaktu'), 1, {}, 21, expected);
        await linked(() => click('Następna'), 2, {}, 21, ['Linked 21']);
        await linked(() => filter('Rodzaj', 'Task'), 1, { kind: 'Task' }, 20, expected);
        const criteria = { kind: 'Task', status: 'InProgress' };
        await linked(() => filter('Status', 'InProgress'), 1, criteria, 1, ['Linked 01']);
        grant('contacts-only');
        await linked(() => click('Odśwież'), 1, criteria, null);
        await visible('Kontakt — Maria Zima');
        await click('Wróć do kontaktu');
        await page.getByRole('button', { name: 'Aktywności kontaktu', exact: true }).waitFor();
        assert.equal(await page.locator('app-activity-list').count(), 0);
        assert.deepEqual(activityReads, Array(5).fill(row.id));
        console.log('Contact activities with two read grants, isolated pages, filters, revoked 403 and preserved contact passed');
      }
      await directory(() => click('Wróć do kontaktów'), 2);
    }
    assert.equal(activityReads.length, 5);
    assert.equal(posts.length, 0);
    await click('Dodaj kontakt');
    await visible('bez przypisania do klienta');
    const firstName = page.getByLabel('Imię (wymagane)');
    await firstName.fill('Ada');
    await page.getByLabel('Nazwisko (wymagane)').fill('Adams');
    const draft = { firstName: 'Ada', lastName: 'Adams', email: null, phone: null, jobTitle: null, isActive: true };
    const [denied] = await Promise.all([page.waitForResponse(contactPost), click('Zapisz kontakt')]);
    assert.equal(denied.status(), 403);
    await visible('Brak uprawnień do dodania kontaktu');
    assert.deepEqual(posts, [draft]);
    assert.deepEqual(await directory(() => click('Odśwież'), 2), secondPage);
    assert.equal(await firstName.inputValue(), 'Ada');
    console.log('Standalone contact denial left page two unchanged and retained the draft');

    grant('contacts-creator');
    const me = await page.request.get('http://127.0.0.1:5080/api/me', {
      headers: { Authorization: await denied.request().headerValue('authorization') }, maxRedirects: 0,
    });
    assert.equal(me.status(), 200);
    assert.deepEqual((await me.json()).permissions.sort(), ['contacts.create', 'contacts.read']);
    console.log('Standalone creator permissions confirmed without customer access');
    const save = page.getByRole('button', { name: 'Zapisz kontakt', exact: true });
    const [created, refreshed] = await Promise.all([
      page.waitForResponse(contactPost),
      directory(() => save.evaluate(button => { button.click(); button.click(); }), 1, 200, 27),
    ]);
    assert.equal(created.status(), 201);
    const record = await created.json();
    assert.equal(created.headers().location, '/api/contacts/' + record.id);
    // Database timestamps can have different precision after a round trip.
    const matches = refreshed.filter(row => row.id === record.id);
    assert.equal(matches.length, 1);
    for (const item of [record, matches[0]]) {
      assert.equal(item.customerId, null);
      for (const [key, value] of Object.entries(draft)) assert.equal(item[key], value);
    }
    await visible('Zapisano kontakt');
    const beforeEdit = await directory(() => click('Następna'), 2, 200, 27);
    assert.deepEqual(posts, [draft, draft]);
    console.log('Standalone contact 403 unchanged, draft retained, create/read only, single 201 and unlinked page one readback passed');

    grant('contacts-editor');
    const local = {
      headers: { Authorization: await created.request().headerValue('authorization') }, maxRedirects: 0,
    };
    const profile = await page.request.get('http://127.0.0.1:5080/api/me', local);
    assert.equal(profile.status(), 200);
    assert.deepEqual((await profile.json()).permissions.sort(), ['contacts.read', 'contacts.update']);
    await click('Otwórz kontakt Maria Zima');
    await visible('Kontakt — Maria Zima');
    assert.equal(await page.getByRole('button', { name: 'Edytuj kontakt' }).count(), 0);
    await directory(() => click('Wróć do kontaktów'), 2, 200, 27);
    const target = secondPage.find(row => row.email === 'iga@example.test');
    assert.equal(target.customerId, null);
    const url = base + '/api/contacts/' + target.id;
    const basic = url + '/basic-details';
    const edit = async () => {
      const [fresh] = await Promise.all([
        page.waitForResponse(r => r.url() === url && r.request().method() === 'GET'),
        click('Edytuj kontakt'),
      ]);
      assert.equal((await fresh.json()).customerId, null);
      await save.waitFor();
    };
    await click('Otwórz kontakt Iga Zwolna');
    await visible('Kontakt — Iga Zwolna');
    await edit();
    await firstName.fill('Irena');
    const put = () => page.waitForResponse(r => r.url() === basic && r.request().method() === 'PUT');
    const [renamed, readback] = await Promise.all([
      put(), page.waitForResponse(r => r.url() === url && r.request().method() === 'GET'),
      save.evaluate(button => { button.click(); button.click(); }),
    ]);
    assert.equal(renamed.status(), 200);
    const input = { firstName: 'Irena', lastName: 'Zwolna', isActive: true,
      email: 'iga@example.test', phone: '456', jobTitle: 'Manager', expectedVersion: target.version };
    assert.deepEqual(renamed.request().postDataJSON(), input);
    assert.equal(readback.status(), 200);
    const result = await readback.json();
    assert.equal(result.id, target.id);
    assert.equal(result.customerId, null);
    assert.deepEqual(result.customFields, { region: 'west' });
    await visible('Kontakt — Irena Zwolna');
    await edit();
    await firstName.fill('Szkic');
    grant('contacts-only');
    const [revoked] = await Promise.all([put(), save.click()]);
    assert.equal(revoked.status(), 403);
    assert.deepEqual(revoked.request().postDataJSON(), {
      ...input, firstName: 'Szkic', expectedVersion: target.version + 1,
    });
    await visible('Brak uprawnień do edycji kontaktu');
    assert.equal(await firstName.inputValue(), 'Szkic');
    await click('Anuluj edycję');
    const returned = await directory(() => click('Wróć do kontaktów'), 2, 200, 27);
    const stored = returned.find(row => row.id === target.id);
    assert.deepEqual(stored, { ...target, firstName: 'Irena', version: target.version + 1, updatedAt: stored.updatedAt });
    assert.deepEqual(returned.filter(row => row.id !== target.id), beforeEdit.filter(row => row.id !== target.id));
    assert.deepEqual(puts, [basic, basic]);
    assert.deepEqual(posts, [draft, draft]);
    grant('verify-standalone');
    console.log('Standalone basic edit without customer access, optional values, both custom fields, revoked 403 and page two return passed');
    grant('deny');
    await directory(() => click('Odśwież'), 2, 403);
    assert.deepEqual(unexpected, []);
    console.log('Contacts-only directory, tenant isolation, linked and standalone details, page two return and revocation 403 passed');
  } finally {
    grant('allow');
  }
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
    await check(browser, 'owner');
    await check(browser, 'expiry');
    await check(browser, 'reader');
  } finally {
    await browser.close();
  }
})().catch(error => {
  // Browser error details may include callback parameters.
  const line = error.stack?.match(/smoke[.]cjs:(\d+):/)?.[1];
  console.error('Browser smoke failed', error.name, line ?? 'unknown line');
  process.exitCode = 1;
});
