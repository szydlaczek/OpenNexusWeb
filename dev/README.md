# Local Customers acceptance

Use a clean Linux shell, Docker with Compose v2, Bash, OpenSSL 3, Python 3, Chromium, Node 24 and the .NET 10 SDK from the API's global.json. Use a fresh sibling checkout of [OpenNexusApi](https://github.com/szydlaczek/OpenNexusApi) without user JWT overrides. Run these commands from OpenNexusWeb. This disposable stack is for a trusted local machine only.

```sh
git -C ../OpenNexusApi checkout --detach 87ef489bd62b6ab9e13444c7c822a08aff25d86f
npm ci
bash dev/start.sh ../OpenNexusApi/api
```

The launcher prints a private temporary path, starts isolated Keycloak, PostgreSQL and RabbitMQ containers, applies the eight migrations and runs the API on the host. It uses only loopback ports 8443, 15432, 15672 and 5080. Leave it running. Once the API is listening, use the printed path in a second terminal.

```sh
state=/tmp/web02.REPLACE
curl --fail http://127.0.0.1:5080/health/ready
python3 dev/seed.py "$state"
npm start
```

Seed once per fresh stack. Choose either the automated or manual path below.

## Sign in to the local demo

After the seed command and `npm start`, launch the [isolated Chromium profile](#manual-browser-checks). At `http://127.0.0.1:4200/` choose **Przejdź do klientów** and **Zaloguj się**. Use one of these accounts on the local Keycloak page.

| Email | Password file | Access in Web Demo |
| --- | --- | --- |
| `admin@example.test` | `$state/admin-password` | Directory Owner, including customer editing |
| `dev@example.test` | `$state/password` | Reader with only `customers.read` initially |

Read the selected file privately using the **Local state** directory from this run. Each fresh stack generates independent random passwords. Keep the temporary directory (including the realm import) out of source control, logs, screenshots and artifacts. Close the disposable browser and stop both servers with Ctrl+C when finished. The launcher removes the directory and containers.

The demo Owner is limited to **Web Demo** and cannot provision tenants or administer Keycloak. Use **Edytuj** on **Demo Web** to check access, then **Anuluj** and **Wyloguj się**. Use Reader for the manual denial checks. These accounts exist only in the disposable development stack. The tested target is Linux. See the [untested Windows instructions](#windows-with-wsl2).

## Open Swagger UI alongside the demo

While signed in as Owner, open [Swagger UI](http://127.0.0.1:5080/swagger) in a second tab. The Development API started by `dev/start.sh` already serves both the panel's API requests and the documentation on port 5080. Leave that process running and skip any separate API launch.

Look for `POST /api/search` in the viewer. Chrome should fetch [the existing OpenAPI document](http://127.0.0.1:5080/openapi/v1.json) with HTTP 200. The viewer is read-only and anonymous. Keep passwords and tokens in the normal panel sign-in flow.

## Automated browser smoke

[dev/smoke.cjs](smoke.cjs) runs the full suite. [e2e/sales.cjs](../e2e/sales.cjs) contains the pipeline list, pipeline scope, opportunity creation and closing scenarios.

Wait for `http://127.0.0.1:4200/` to respond. In a third terminal at the repository root, use installed Google Chrome (Playwright channel `chrome`). The [CI job](../.github/workflows/frontend.yml) uses the same [script](smoke.cjs) with a temporary browser dependency.

```sh
state=/tmp/web02.REPLACE
python3 dev/seed.py "$state" isolation-fixture
npm install --prefix "$state/browser-tools" --ignore-scripts playwright@1.62.1
NODE_PATH="$state/browser-tools/node_modules" node dev/smoke.cjs "$state"
```

Expect exit 0 and the checks below at 320×640. The first Chrome session signs in as the demo Owner, checks Swagger UI and its OpenAPI response in another tab, opens the editor, creates one contact and signs out. The smoke uses that session's bearer only on loopback to check /api/me, one listed tenant, 404 for the other tenant and customer, and 403 for tenant provisioning. A Reader session advances the clock six minutes to check expiry. A fresh Reader login confirms only customers.read via /api/me and completes the workflow. Initially only **Demo Web** should be returned despite the second tenant. The script then adds a second local customer, grants the disposable Reader `contacts.read` and checks both contact lists, including page two for Demo Web. It queries the foreign customer ID with the local Reader and expects zero contacts. Removing only `contacts.read` must hide the displayed contacts while allowing return to Customers. The activities check grants only `activities.read` alongside `customers.read`. It checks direct links across two customers, excludes a contact-only note and a foreign tenant, verifies UTC and changes each filter from page two. Revoking `activities.read` clears the rows and still allows return to Customers. The final field check below uses only disposable data. Stop both servers with Ctrl+C after success or failure and start fresh before repeating.

## Sales pipelines

Open **Lejki sprzedaży** after signing in. The list uses `GET /api/sales/pipelines?page=1&pageSize=20` and subsequent pages. It displays each name, active state and the stage names in response order. The API checks `sales.pipelines.read` independently of opportunity access.

The disposable Chrome smoke checks two pages, tenant isolation and stage order with only pipeline read access. Switching the test role to only `sales.opportunities.read` must yield 403 on refresh and clear the list.

Choose **Pokaż szanse** on a pipeline to open the existing opportunities list. Only the validated pipeline ID goes into the API query. It stays out of the browser address and persistent storage. The API checks `sales.opportunities.read` independently. A denied request never triggers an unfiltered query. **Wróć do lejków** reloads the original pipeline page. **Wszystkie szanse sprzedaży** explicitly opens the unfiltered list. Reloading the browser returns to the pipeline list.

Chrome checks the denial with pipeline access alone, then uses both read permissions to distinguish 21 open opportunities in Demo from the single win in Local 20. It checks the exact requests through paging, status selection, refresh, detail return and clearing.

### Creating an opportunity

Choose **Dodaj szansę** on an active pipeline. Select an active stage from that page, enter a title (up to 200 characters), amount (0 through 1 000 000 000 000, up to two decimal places with a comma or dot) and currency (PLN, EUR, USD, GBP or CHF). The form sends only these three values and the two IDs to `POST /api/sales/opportunities`. The API checks `sales.opportunities.create`, `sales.pipelines.read` and stage availability. Companies requiring custom fields cannot complete this form.

A 201 confirms creation even when the following list read is denied. If the outcome is uncertain, verify the list with someone who has access before trying again. Leaving the form discards the draft.

The disposable Chrome test creates one opportunity in Local 01 without opportunity, customer or contact read access. It then removes create access, checks a denied submission and reads the saved values with the sales reader.

## Sales opportunities

Choose **Szanse sprzedaży** after signing in. The [list endpoint](https://github.com/szydlaczek/OpenNexusApi/blob/87ef489bd62b6ab9e13444c7c822a08aff25d86f/api/src/Modules/Sales/Features/SalesEndpoints.cs) requires `sales.opportunities.read`. Choose **Otwarte**, **Wygrane** or **Przegrane** to send `Open`, `Won` or `Lost` to the [server before counting and paging](https://github.com/szydlaczek/OpenNexusApi/blob/87ef489bd62b6ab9e13444c7c822a08aff25d86f/api/src/Modules/Sales/Features/Opportunities/OpportunityRequests.cs#L122-L128). **Wszystkie** omits the status parameter. Changing the selection resets the page to one. Paging, **Odśwież** and returning from details retain the selection.

The disposable isolation fixture creates 21 open opportunities and one win in the demo company. The only lost opportunity belongs to another company, so **Przegrane** shows no matches. Chrome checks both pages with the single read permission, verifies that no other module is queried and confirms that a denied refresh clears the rows.

Use **Otwórz** to read a fresh opportunity by ID with the same read grant. The description is plain text and the expected closing date is a calendar day independent of the browser time zone. **Wróć do szans sprzedaży** requests the same page again. The smoke opens the last open opportunity on page two, checks a foreign ID directly for 404 and revokes access before reopening the row.

### Marking an opportunity as won

Open an opportunity, choose **Oznacz jako wygraną** and review the confirmation before selecting **Potwierdź wygraną**. The action requires an open record with a valid version and a granted Open → Won transition from `GET /api/metadata/entities/sales.opportunity/operations`. The API checks `sales.opportunities.update` on `POST /api/sales/opportunities/{id}/status`. A conflict requires a fresh read and a new decision. Returning to the list retains the page, status filter and pipeline selection.

The disposable Chrome test uses only opportunity read and update access. It checks revocation, a double click, persisted links and custom data, the new version and a conflict caused by another request closing a second opportunity.

### Marking an opportunity as lost

From an open opportunity, select **Oznacz jako przegraną**, enter a reason and choose **Potwierdź przegraną**. The API must advertise Open → Lost separately. The reason must contain non-whitespace text and fit within 1000 UTF-16 code units before trimming. The form sends the trimmed reason in the JSON body only for Lost. The UI displays it as plain text on fresh Lost detail reads and omits it from lists.

Validation errors keep the draft in memory. Cancelling, leaving, losing access or changing identity clears it. After a conflict or uncertain result, refresh details before deciding again. Chrome checks both outcomes using only opportunity read and update grants.

Use the pinned API from PR #37. It excludes command data from `OpportunityStatusCommand.ToString()`. Infrastructure that captures request bodies may still see the reason.

### Reopening an opportunity

Open a won or lost opportunity, choose **Otwórz ponownie**, then **Potwierdź ponowne otwarcie**. The action requires the matching transition, `sales.opportunities.update` and the granted `reopening` condition for `sales.pipelines.read`. Reading details still requires only opportunity read access. The app sends only the current version and Open status. At submission the API checks permissions and whether the original pipeline and stage are still active.

The disposable Chrome test checks both outcomes, cleared closing data, stage probability and retained links. It also covers an inactive pipeline, revoked pipeline access and a concurrent reopening. Refresh details after a rejection or conflict before deciding again.

## Contact creation

For a standalone contact, choose **Kontakty** in the main navigation, then **Dodaj kontakt**. The form omits `customerId` and never requests a customer. In the disposable smoke, a Reader with only `contacts.read` gets 403 and keeps the draft. The local `contacts-creator` fixture grants only `contacts.create` and `contacts.read`. Submitting the same draft twice quickly must produce one POST, one 201 and one unlinked record on the refreshed first page for the test surname.

Sign in as the demo Owner. Choose **Kontakty** on **Demo Web**, then **Dodaj kontakt**. Enter first and last names (up to 100 characters each). Email (320), phone (50) and job title (100) are optional. Status defaults to active. Try an invalid email, correct it and choose **Zapisz kontakt**. The browser smoke checks validation, double submission, a single 201 with Location and readback for the selected customer. It also checks that Reader with both read permissions receives 403, keeps the draft and leaves the other customer's list unchanged.

The [contact API](https://github.com/szydlaczek/OpenNexusApi/blob/350d940299b6d750b7b10c711236ed8f8c0142da/api/src/Modules/Contacts/Features/ContactRequests.cs) requires `contacts.create` and [checks](https://github.com/szydlaczek/OpenNexusApi/blob/350d940299b6d750b7b10c711236ed8f8c0142da/api/src/Modules/Contacts/Services/ContactReferencesGuard.cs) `customers.read` for the fixed link. The form sends no custom fields. Required custom fields can block creation. A successful save refreshes page one in surname order. The new record can be on another page and the list separately requires `contacts.read`. If the outcome is uncertain, verify the list before resubmitting. The form never retries POST automatically.

## Contact editing

For an unlinked contact, choose **Kontakty** from the main navigation, then **Otwórz** and **Edytuj kontakt**. The list, details and fresh edit read must all return an explicit `customerId: null`. Linked contacts remain read-only here. The disposable Chrome smoke checks the `contacts-editor` fixture with only `contacts.read` and `contacts.update`, changes a first name, revokes update before a second save and verifies the 403 and retained draft. It returns to page two and verifies the optional values, lack of a link and both stored custom fields, including one hidden from the editor.

As Owner, choose **Kontakty** on a customer, then **Otwórz** and **Edytuj kontakt**. The editor checks the granted `update-basic-details` operation at `GET /api/metadata/entities/contacts.contact/operations` and reads the contact again. It requires a matching contact and customer, complete basic fields and a positive version. Search stays read-only.

Try changing just the first name. Reopen the contact and check the email, phone and job title. Clear only the phone and verify that the other values survive. The [API](https://github.com/szydlaczek/OpenNexusApi/blob/350d940299b6d750b7b10c711236ed8f8c0142da/api/specs/contacts-activities.md#contact-basic-details) treats either omission or null as clearing an optional field. The form sends all three keys with firstName, lastName, isActive and expectedVersion. Only `PUT /api/contacts/{id}/basic-details` is used. The editor never submits customerId or customFields.

On 409, the draft stays locked until **Wczytaj aktualną wersję** succeeds or the user cancels. Compare the draft before replacing it. Save again explicitly. The smoke checks a concurrent update, stored link and custom values, a denied Reader update and return to the original list page.

## Contact activities

In **Kontakty**, open a contact and choose **Aktywności kontaktu**. The button appears after the contact detail read succeeds. Only then can the user request [activities linked directly to that contact](https://github.com/szydlaczek/OpenNexusApi/blob/87ef489bd62b6ab9e13444c7c822a08aff25d86f/api/src/Modules/Activities/Features/ActivityRequests.cs#L157). Existing rows are read-only. **Wróć do kontaktu** closes it and **Wróć do kontaktów** returns to the same directory page.

Choose **Dodaj aktywność** to create a note or task for the displayed contact. The form sends only the contact link, even if the contact belongs to a customer. With `contacts.read` and `activities.create`, saving can succeed without `activities.read`. If **Zapisano aktywność** appears with a list access warning, the record was saved. Do not submit it again.

The disposable Chrome smoke checks a denied write, a single successful POST on double click and readback after restoring list access. Its separate list scenario uses only `contacts.read` and `activities.read`. It checks two pages, kind and status filters and exclusion of unrelated records. Revoking only `activities.read` clears the rows and leaves the contact visible.

## Activities directory

Choose **Aktywności** in the signed-in menu. The disposable `activities-only` fixture grants only `activities.read`. The smoke checks both pages, including a contact-only note, UTC deadlines, filter changes from page two, empty results and a 403 after revocation. No related records are fetched. Linked IDs, related names and custom fields are omitted from the display.

Use **Szukaj w aktywnościach** and press Enter or **Szukaj**. The [API](https://github.com/szydlaczek/OpenNexusApi/blob/87ef489bd62b6ab9e13444c7c822a08aff25d86f/api/src/Modules/Activities/Features/ActivityRequests.cs#L149-L152) matches a literal, case-sensitive fragment of the subject or description. The [limit](https://github.com/szydlaczek/OpenNexusApi/blob/87ef489bd62b6ab9e13444c7c822a08aff25d86f/api/src/Modules/Activities/Features/ActivityValidation.cs#L47) is 200 UTF-16 code units before trimming. **Wyczyść frazę** removes only this filter. The Web app keeps the term in memory, outside the address bar and browser storage. A submitted nonempty term goes only in the JSON body of [POST /api/activities/search](https://github.com/szydlaczek/OpenNexusApi/blob/87ef489bd62b6ab9e13444c7c822a08aff25d86f/api/src/Modules/Activities/Features/ActivitySearchEndpoint.cs), together with pagination and active filters. Infrastructure may log request bodies. With no term the directory uses GET without `search`. Chrome checks a simulated 405 and a real revoked 403 without GET fallback. Use synthetic terms in the demo.

Choose **Dodaj aktywność** here for a standalone note or task. The [API reference guard](https://github.com/szydlaczek/OpenNexusApi/blob/350d940299b6d750b7b10c711236ed8f8c0142da/api/src/Modules/Activities/Services/ActivityReferencesGuard.cs) skips linked record checks when both links are absent. The form sends only subject, kind, initial status, description and UTC due time. After 403 the draft stays open. The smoke grants the disposable account only `activities.create` and `activities.read` and checks a single 201 after two clicks. The refreshed first page retains the filters. A message explains when the filters hide the new record. After an uncertain response, refresh the list and check the filters before manually trying again.

**Termin do (UTC)** applies only to the global directory. The [API comparison](https://github.com/szydlaczek/OpenNexusApi/blob/151544c12212954f36a40d2104cf5f640dd89f6f/api/src/Modules/Activities/Features/ActivityRequests.cs#L117) includes deadlines through `23:59:59.999999Z` on the chosen day and excludes undated records. Clearing the date removes `dueBefore` while preserving kind and status. The Warsaw Chrome smoke selects 2030-01-02 from page two and checks the last microsecond of that date, midnight on January 3 and the return of an undated note after clearing the date.

## Activity details

Choose **Otwórz** on a global activity row to read the description and available dates in UTC. **Wróć do aktywności** reloads the current page with the same filters. The disposable smoke opens a note on page two with only `activities.read`, checks literal markup and line breaks, and opens a task with all three filters set. A direct request for the other tenant's fixture returns 404. Revoking the read permission before opening a note clears the list and shows a permission warning. Details never fetch customers or contacts.

With the granted `update-basic-details` operation, choose **Edytuj aktywność** in global details. Only subject, description, due time and the detail version go to `PUT /api/activities/{id}/basic-details`. An unchanged local minute preserves the original timestamp exactly. A new local deadline follows the creation rules for DST. After conflict, review the draft before **Odrzuć szkic i odśwież** discards it. The Warsaw Chrome smoke edits a linked task with only activity read and update access and checks the customer link, custom field, status, precision, clearing and conflict handling.

## Task completion

In the global **Aktywności** list, **Oznacz jako ukończone** is available for planned or in-progress tasks with a valid ID and version when the metadata endpoint grants the dedicated operation. The API checks `activities.update` again. Success refreshes the same filtered page. After conflict or uncertain delivery, choose **Odśwież** and review the state before deciding whether to try again.

The disposable smoke creates a standalone task in Chrome with a local deadline, then switches to only `activities.read` and `activities.update`. It checks one completion on double click, disappearance under Planned, the original deadline under Completed and a separate task for revocation and a concurrent completion. No customer access is needed.

For completed tasks, **Otwórz ponownie** requires the separate [reopen capability](https://github.com/szydlaczek/OpenNexusApi/blob/87ef489bd62b6ab9e13444c7c822a08aff25d86f/api/src/Modules/Activities/ActivitiesMetadata.cs#L36). The smoke checks a single versioned POST on double click, disappearance from Completed and return under Planned with the original description and deadline and no completion time. It also verifies revocation and conflict with no automatic retries.

## Quick activity acceptance

From **Aktywności** on a customer row choose **Dodaj aktywność**. The smoke checks two independent 403 responses on the disposable Reader. The form submits without `activities.create`, then a direct POST with the same body and session omits only the `customers.read` grant. With both permissions, two clicks produce one POST and one new task. Check 201 and Location, success under a Call filter, refresh and the unfiltered count. A required activity field added last forces 400 and leaves the note draft intact.

The [API input](https://github.com/szydlaczek/OpenNexusApi/blob/6ad74757b20ed4bf6080066c303783de92ec9825/api/src/Modules/Activities/Contracts/ActivityContracts.cs) uses a nonblank string `subject` (200), nullable string `description` (4000), string `kind` (Note or Task here), initial string `status` (Planned or InProgress), and a nullable Guid `customerId` required by this screen. Optional `dueAt`, `startsAt` and `endsAt` are DateTimeOffset values normalized to UTC. An end requires a start and cannot precede it. Quick create sends only the due time or null. Past dates are valid. In Europe/Warsaw the smoke rejects a skipped spring minute and verifies summer conversion. Repeated local times use the earlier instant. No contact, custom fields or server-managed properties are submitted. The form blocks concurrent submits. After an uncertain result, check the list before manually trying again because POST has no documented idempotency guarantee.

## Manual browser checks

In a third terminal, open a separate Chromium profile trusting the generated localhost key only for this run. Use the [local demo credentials](#sign-in-to-the-local-demo) above. Steps 1–7 exercise Reader.

```sh
state=/tmp/web02.REPLACE
pin=$(openssl x509 -in "$state/tls.crt" -pubkey -noout | openssl pkey -pubin -outform DER | openssl dgst -sha256 -binary | openssl base64 -A)
chromium --user-data-dir="$state/browser" --ignore-certificate-errors-spki-list="$pin" http://127.0.0.1:4200/ &
```

1. Check that `curl -i http://127.0.0.1:4200/api/customers` gives 401. Follow **Przejdź do klientów** and **Zaloguj się**. Enter `dev@example.test` and the password on Keycloak. Expect **Demo Web** at /customers.
2. Run `python3 dev/seed.py "$state" deny` and click **Odśwież**. Expect a permission warning. Repeat with `allow` and refresh to recover without signing in again.
3. In the third terminal run `python3 dev/seed.py "$state" paging-fixture` once. Search for **Paging** (22 results), choose **Aktywny** (21), then **Następna** (Paging 21). Choose **Nieaktywny** to return to page 1 (Paging 22).
4. Watch the customer requests in the browser Network panel without exporting credentials. Click **Dodaj klienta**. Enter **Paging 23**, **Nieaktywny** and phone `123456789`. **Zapisz** returns 403 for Reader. Run `python3 dev/seed.py "$state" writer-fixture` to grant create and update on this stack. Try email `invalid` (400 and **Sprawdź dane klienta**), then `test@example.test` (201).
5. In tab A click **Edytuj** for **Paging 23** (GET 200). Note the version and type **Paging 24** without saving. In tab B open the home URL again, follow the sign-in flow and search for **Paging 23**. Edit the same customer to **Paging 23B** and save (PUT 200).
6. Save tab A with its original `expectedVersion`. Expect 409, the draft **Paging 24** and no **Zapisz**. Click **Wczytaj aktualną wersję**. Expect **Paging 23B** and version increased by one. Re-enter **Paging 24** and explicitly save (PUT 200 with the fresh version). Reopen and check the name, phone, email and inactive status.
7. Restore Reader with `python3 dev/seed.py "$state" allow` even if a check fails. Click **Wyloguj się** and check that the list disappears and sign-in returns. Close Chromium and stop both servers with Ctrl+C. The launcher removes its Compose project, volumes and temporary files on exit. After an abrupt shutdown, check for leftover containers and private files before restarting.

## Automated field safety check

Open **Edytuj** with a customer detail GET and check `GET /api/metadata/entities/customers.customer/operations`. The editor requires a granted `update-basic-details` operation. Older APIs without it leave editing disabled. Save only through `PUT /api/customers/{id}/basic-details` with name, email, phone, status and expectedVersion. No custom values appear in the form or payload. A missing route or record (404/405) leaves the draft in place. Component tests verify that no failure triggers a full PUT. Creation still uses POST.

Before logout the smoke creates Paging 25 with one visible and one restricted field. It grants access between GET and save without changing the version, verifies both stored values and checks a stale 409 against the entire record. A second edit revokes access before save and checks that the PUT response hides the restricted field. A privileged test read confirms both values survived. Use a fresh stack each time. The smoke restores Reader in a finally block.

## Search by name

Use the [pinned search contract](https://github.com/szydlaczek/OpenNexusApi/blob/6ad74757b20ed4bf6080066c303783de92ec9825/api/specs/cross-module-search.md#opennexusweb-contract). On a fresh manual stack after sign-in, run `python3 dev/seed.py "$state" search-fixture` once. Open **Szukaj** in the main navigation. Submit **Łódź** to find **Łódź Serwis**. Both **łódź** and **lodz** should return no matches. Matching uses a literal substring of 2–100 UTF-16 units after trimming.

Use the same seed command with `contacts-reader` to grant both reads. **Serwis** should show one customer and one contact. With `contacts-only`, only **Ewa Serwis** appears. Open that contact and check the email. Search again, switch to `deny` before opening the contact and expect a permission warning with no remaining hits. Restore `allow` after the test. The automated smoke also checks the foreign tenant, token expiry and **Następna strona** with 21 contacts from the contacts fixture.

The panel sends only term, limit (20) and opaque cursor in the JSON body of POST /api/search. No total is requested. Keep bodies, results, cursors and credentials out of logs. Detail reads use the selected kind and UUID. Returning from a detail runs a fresh first page. A changed term, session change or denied read discards the old page. Keycloak fixes one company per login in this setup, so the component tests simulate a change of company on token refresh.

## Trust boundary

The development build enables the public web client only on http://127.0.0.1:4200. The callback is /callback and POST logout returns to /customers. Keycloak JS handles authorization code exchange with S256 PKCE. Bearer requests stay on the same origin and use fixed paths for customers, customer operations, contacts, activities, sales pipelines, sales opportunities and POST /api/search. Customer, contact and opportunity detail paths require validated UUIDs. The development proxy forwards them to http://127.0.0.1:5080 without following redirects.

The API uses HTTPS metadata and signing keys from https://localhost:8443/realms/web. Both Audience and ValidAudience are opennexus-api. The generated certificate lasts one day. A fixed mapper signs one random test company UUID as tenant_id. The SPA cannot select a company. The tenant creation ID in seed.py is only for Directory provisioning.

A separate confidential service client has no interactive login. Its generated secret stays local. Only its issuer and subject are configured for provisioning. It creates the demo tenant, retrieves its system Owner role and creates a separate Reader role. The seed creates new memberships for the two fresh Keycloak UUIDs (sub) and a sample customer through authenticated loopback API calls. Email is only a login identifier. Directory resolves current access on each request.

## Windows with WSL2

This is a Linux workflow. The following WSL2 setup is unverified on Windows. Use [Docker Desktop with Linux containers and WSL integration](https://docs.docker.com/desktop/features/wsl/) enabled for your distribution. Clone both repositories side by side under the Linux home directory (for example ~/src) using Git inside WSL with LF line endings. Install the Linux tools listed above in that distribution, including a Chromium browser that runs under [WSLg](https://learn.microsoft.com/en-us/windows/wsl/tutorials/gui-apps).

Run all three terminals in the same WSL distribution. Before starting, check that `docker info`, `docker compose version`, `dotnet --version` (from OpenNexusApi/api), `node --version` and `chromium --version` work there. Use the Linux Chromium command above so that the disposable profile and certificate pin stay in WSL. If the browser executable has a different name, substitute that name. If WSLg or Docker integration is unavailable, use a Linux host. Keep all bindings on loopback and avoid installing the temporary certificate system-wide.

Run `bash dev/test-cleanup.sh` to check cleanup on Python and OpenSSL failures without starting Docker.
