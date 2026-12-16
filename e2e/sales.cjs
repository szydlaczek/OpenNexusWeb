const assert = require('node:assert/strict');

async function checkPipelines({ page, click, visible, base, grant }) {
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

async function checkPipelineScope({ page, click, visible, base, grant, opportunityOperations }) {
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

async function checkOpportunityCreation({ page, click, visible, base, grant }) {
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

async function checkClosing({ page, click, visible, base, grant }) {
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
    await visible('Brak uprawnień do zmiany statusu');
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
  assert.equal(await page.getByRole('button', { name: 'Otwórz ponownie', exact: true }).count(), 0);
  await checkReopening({ page, click, visible, grant, endpoint, list, headers });
}

async function checkReopening({ page, click, visible, grant, endpoint, list, headers }) {
  grant('opportunity-reopener');
  const traffic = [];
  const expected = [];
  const track = request => {
    if (request.method() !== 'GET' || request.url().includes('/api/sales/pipelines')) traffic.push(request.url());
  };
  page.on('request', track);
  const filter = page.getByRole('combobox', { name: 'Status' });
  const back = status => Promise.all([
    page.waitForResponse(list + '&status=' + status), click('Wróć do szans sprzedaży'),
  ]);
  const select = async status => {
    const [response] = await Promise.all([
      page.waitForResponse(list + '&status=' + status), filter.selectOption(status),
    ]);
    return (await response.json()).items;
  };
  const path = item => endpoint + '/' + item.id;
  async function prepare(item, reload = false) {
    const [response] = await Promise.all([
      page.waitForResponse(path(item)), click(reload ? 'Odśwież szczegóły' : 'Otwórz szansę ' + item.title),
    ]);
    await click('Otwórz ponownie');
    await visible('Potwierdź ponowne otwarcie');
    return response.json();
  }
  const confirm = page.getByRole('button', { name: 'Potwierdź ponowne otwarcie', exact: true });
  const body = item => ({ expectedVersion: item.version, status: 'Open' });
  async function submit(item, status) {
    expected.push(path(item) + '/status');
    const [response] = await Promise.all([page.waitForResponse(path(item) + '/status'), confirm.dblclick()]);
    assert.equal(response.status(), status);
    assert.equal(response.request().method(), 'POST');
    assert.deepEqual(response.request().postDataJSON(), body(item));
  }

  await back('Open');
  const won = await select('Won');
  const inactive = await prepare(won.find(item => item.title === 'Demo deal 22'));
  await submit(inactive, 400);
  await visible('Nie otwarto szansy');
  const [unchanged] = await Promise.all([page.waitForResponse(path(inactive)), click('Odśwież szczegóły')]);
  await visible('Status: Wygrana');
  assert.deepEqual(await unchanged.json(), inactive);
  await back('Won');

  const concurrent = await prepare(won.find(item => item.title === 'Demo deal 1'));
  const competing = await page.request.post(path(concurrent) + '/status', {
    headers, maxRedirects: 0, data: body(concurrent),
  });
  assert.equal(competing.status(), 200);
  await submit(concurrent, 409);
  await visible('Szansa uległa zmianie');
  assert.equal(await confirm.count(), 0);
  await click('Odśwież szczegóły');
  await visible('Status: Otwarta');
  await back('Won');

  const linked = await prepare(won.find(item => item.title === 'Linked sale'));
  grant('opportunity-updater');
  await submit(linked, 403);
  await visible('Brak uprawnień do zmiany statusu');
  assert.equal(await page.locator('main h2, main .description').count(), 0);
  grant('opportunity-reopener');
  for (const status of ['Won', 'Lost']) {
    const before = status === 'Won' ? await prepare(linked, true) : await prepare((await select('Lost'))[0]);
    assert.equal(before.status, status);
    assert.ok(before.closedAt);
    if (status === 'Lost') assert.ok(before.lostReason);
    const [read] = await Promise.all([page.waitForResponse(path(before)), submit(before, 200)]);
    await visible('Status: Otwarta');
    const after = await read.json();
    assert.equal(after.status, 'Open');
    assert.equal(after.version, before.version + 1);
    assert.equal(after.closedAt, null);
    assert.equal(after.lostReason, null);
    assert.equal(after.probability, 50); // Initial stage in the disposable Demo pipeline
    for (const key of ['id', 'title', 'description', 'pipelineId', 'stageId', 'customerId', 'contactId',
      'amount', 'currency', 'customFields', 'expectedCloseOn']) assert.deepEqual(after[key], before[key]);
    assert.equal(await page.locator('main .lost-reason').count(), 0);
    const [filtered] = await back(status);
    assert.ok(!(await filtered.json()).items.some(row => row.id === before.id));
  }
  page.off('request', track);
  assert.deepEqual(traffic, expected);
  console.log('Opportunity reopening: both outcomes, independent grants, 400, 403, 409 and stage probability passed');
}

module.exports = { checkPipelines, checkPipelineScope, checkOpportunityCreation, checkClosing };
