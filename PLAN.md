# OpenNexusWeb development plan

The first milestone is an authenticated Customers workflow backed by OpenNexusApi. Keep this plan in the frontend repository and use the [backend roadmap](https://github.com/szydlaczek/OpenNexusApi/blob/main/ROADMAP.md) for backend priorities and contracts.

| ID | Status | Deliverable | Acceptance |
| --- | --- | --- | --- |
| WEB-01 | Done ([PR #2](https://github.com/szydlaczek/OpenNexusWeb/pull/2)) | Angular workspace with standalone routing, SCSS, a small responsive shell, and `avero-ui` from npm. Start with the verified `avero-ui@0.0.1`; check its peer dependencies against the chosen Angular version and commit the npm lockfile. | A clean checkout passes `npm ci`, the production build, and the first component tests. The shell renders an actual Avero component and is usable at mobile width. |
| WEB-02 | Done ([PR #3](https://github.com/szydlaczek/OpenNexusWeb/pull/3)) | API configuration and sign-in using an external OIDC provider supported by the backend. Confirm the provider, development origins, and how the signed access token receives tenant context before wiring real sign-in. | A real signed-in user can reach the API and use an allowed tenant. Expired sessions and denied access are handled visibly. No secrets or long-lived tokens are committed, and the frontend does not choose tenant scope using arbitrary headers or request bodies. |
| WEB-03 | Done ([PR #4](https://github.com/szydlaczek/OpenNexusWeb/pull/4)) | Customers list using server-side search, status filtering and pagination through `GET /api/customers`. Verify parameter names and response shapes against the backend contract. | Search uses the real API, resets pagination when filters change, and ignores superseded responses. Loading, no results, and errors each have a visible state. |
| WEB-04 | Done ([PR #5](https://github.com/szydlaczek/OpenNexusWeb/pull/5)) | Customer create and edit forms using `POST /api/customers`, `GET /api/customers/{id}`, and `PUT /api/customers/{id}`. | API validation errors appear on the form. Updates use the version read from the API; HTTP 409 offers a reload without silently overwriting the record. Do not send unsupported or hidden custom fields on edit. |
| WEB-05 | Done ([PR #6](https://github.com/szydlaczek/OpenNexusWeb/pull/6)) | Verify and document the first end-to-end slice, then choose the next screen. | CI builds and tests from the lockfile. A smoke test against the development API verifies sign-in, listing, creation, and editing. Record how to reproduce it and any remaining gaps. |

## Next milestone — customer contacts and activities

Follow the [Contacts and Activities contract](https://github.com/szydlaczek/OpenNexusApi/blob/main/api/specs/contacts-activities.md). Both lists use server-side `customerId`, one-based `page`, `pageSize` (1–100) and the returned total count.

### WEB-06 — Customer contacts (Done, [PR #8](https://github.com/szydlaczek/OpenNexusWeb/pull/8))

[Browser smoke](dev/smoke.cjs) passed locally in Chromium at 320×640 with the pinned API. It checked 21 contacts across two pages, return to Customers, a second customer, a foreign tenant probe and independent loss of `contacts.read`. All 31 tests and the production build passed.

Open a read-only list from the selected Customers row using `GET /api/contacts`. Provide a way back to Customers. Show loading, empty, error with retry, sign-in required (401) and access denied (403) states.

On a mobile viewport, open the list, page through it and return. Seed another customer in the same tenant and another tenant. Verify only the selected customer's contacts appear. Keep `customers.read` and revoke `contacts.read` independently to verify 403.

### WEB-07 — Customer activities (Done, [PR #9](https://github.com/szydlaczek/OpenNexusWeb/pull/9))

Open a separate read-only section from the customer row using `GET /api/activities`. Show due dates when present. Filter by `kind` (Note, Task, Call, Meeting) and `status` (Planned, InProgress, Completed, Cancelled). Reset paging when filters change.

Verify filtering and paging with activities linked directly to the customer. Exclude activities linked only to a contact. Defer a combined timeline across contacts and opportunities until CRM-02 defines the contract. Verify 403 when only `activities.read` is revoked.

### WEB-08 — Quick note or task (Done, [PR #10](https://github.com/szydlaczek/OpenNexusWeb/pull/10))

Submit a Note or Task via `POST /api/activities` with the selected `customerId` and initial status Planned or InProgress. Validate the subject and timing, display API validation errors (400) and prevent duplicate submissions. Defer general activity editing and deletion.

Verify that repeated clicks create one record (201 with Location). Check 403 separately for missing `activities.create` and missing `customers.read` when linking a customer.

### WEB-09 — Safe customer edits with custom fields (Done, [PR #11](https://github.com/szydlaczek/OpenNexusWeb/pull/11))

[OpenNexusApi #3](https://github.com/szydlaczek/OpenNexusApi/pull/3) adds an atomic [basic edit](https://github.com/szydlaczek/OpenNexusApi/blob/536bd729be134054b13b575fb300642af901bbc9/api/specs/customer-concurrency.md). Replace the WEB-04 schema guard with a check for the granted `update-basic-details` operation. Edit only through `PUT /api/customers/{id}/basic-details` with name, email, phone, status and expectedVersion. Never submit customFields or retry via full PUT. Keep the draft on 404/405 and require explicit reload on conflict.

The [disposable browser smoke](dev/README.md#automated-field-safety-check) checks both grant changes and response redaction, verifies both values by readback and checks that a stale write changes nothing.

### SEARCH-01 — Customer and contact name navigation (Done, [PR #12](https://github.com/szydlaczek/OpenNexusWeb/pull/12))

Use the [signed search contract](https://github.com/szydlaczek/OpenNexusApi/blob/6ad74757b20ed4bf6080066c303783de92ec9825/api/specs/cross-module-search.md#opennexusweb-contract) without counts. Open each record by ID through its own API. Check independent grants, tenant isolation, case-sensitive literal matching and opaque pagination in the [browser smoke](dev/README.md#search-by-name).

### WEB-10 — Create a contact for the selected customer (Done, [PR #15](https://github.com/szydlaczek/OpenNexusWeb/pull/15))

Use `POST /api/contacts` with the selected customer ID and basic contact fields. Check the API's independent read and create permissions, preserve drafts on validation and access errors and refresh the first page after 201. Verify a single creation and a denied submission in the [browser smoke](dev/README.md#contact-creation). Editing, deletion and custom field forms remain out of scope.

### WEB-11 — Open contact details from a customer (Done, [PR #16](https://github.com/szydlaczek/OpenNexusWeb/pull/16))

Reuse the SEARCH-01 detail view and `GET /api/contacts/{id}`. Check that the contact still belongs to the selected customer. Return to a fresh read of the same list page. Verify revocation on open and return, identity changes and independent access from search with only `contacts.read`. Keep details read-only.

### WEB-12 — Edit basic contact details from a customer (Done, [PR #17](https://github.com/szydlaczek/OpenNexusWeb/pull/17))

Check the [basic edit contract](https://github.com/szydlaczek/OpenNexusApi/blob/350d940299b6d750b7b10c711236ed8f8c0142da/api/specs/contacts-activities.md#contact-basic-details). Read the complete contact again before editing. Always send the seven basic update properties, including all three nullable values, to `PUT /api/contacts/{id}/basic-details`. Preserve the customer link and stored custom fields. Require explicit reload on conflict and keep search read-only. See the [demo checks](dev/README.md#contact-editing).

### WEB-13 — Standalone contacts directory (Done, [PR #18](https://github.com/szydlaczek/OpenNexusWeb/pull/18))

Open **Kontakty** at `/contacts` after sign-in. Page through linked and standalone contacts with `GET /api/contacts` without a customer filter. Use the shared read-only detail view and reload the same page on return. The browser smoke checks an empty directory, tenant isolation, access with only `contacts.read` and revocation in the same session.

### WEB-14 — Create a standalone contact (Done, [PR #19](https://github.com/szydlaczek/OpenNexusWeb/pull/19))

Reuse the contact form in **Kontakty** to create a contact without sending `customerId`. Verify denial, draft retention and one successful POST with only `contacts.create` and `contacts.read` in the [browser smoke](dev/README.md#contact-creation). Reload page one on success.

### WEB-15 — Edit standalone contact details (Done, [PR #20](https://github.com/szydlaczek/OpenNexusWeb/pull/20))

From **Kontakty**, allow basic edits only when the list, detail and fresh pre-edit read all report an explicit null customer ID. Keep linked contacts read-only in the directory. Reuse the operation check and versioned basic update from WEB-12. Verify the [standalone edit](dev/README.md#contact-editing) with only `contacts.read` and `contacts.update`, including revocation and return to the original page.

### WEB-16 — Read-only activities directory (Done, [PR #21](https://github.com/szydlaczek/OpenNexusWeb/pull/21))

Open **Aktywności** from the signed-in menu. Use [GET /api/activities](https://github.com/szydlaczek/OpenNexusApi/blob/350d940299b6d750b7b10c711236ed8f8c0142da/api/src/Modules/Activities/Features/ActivityEndpoints.cs) with only paging, kind and status. Share the customer list controls and UTC deadlines. Verify isolated read access with only `activities.read`, no related lookups, and revocation in the [browser smoke](dev/README.md#activities-directory).

### WEB-17 — Create standalone notes and tasks (Done, [PR #22](https://github.com/szydlaczek/OpenNexusWeb/pull/22))

Use **Dodaj aktywność** in the directory to submit a note or task without customer or contact links. Keep the filters on return to page one and flag a hidden result. Check [standalone creation](dev/README.md#activities-directory) with only `activities.create` and `activities.read`, including a denied write, double submit and UTC readback.

### WEB-18 — Complete a task from the activities directory (Done, [PR #23](https://github.com/szydlaczek/OpenNexusWeb/pull/23))

Check the granted `complete` operation and the current Task status, ID and version. Send only `expectedVersion` to [POST /api/activities/{id}/complete](https://github.com/szydlaczek/OpenNexusApi/blob/151544c12212954f36a40d2104cf5f640dd89f6f/api/specs/contacts-activities.md#complete-a-task). Preserve page and filters on success. Require manual review after conflict or uncertain delivery. See the [browser checks](dev/README.md#task-completion).

### WEB-19 — Filter activities by UTC due day (Done, [PR #24](https://github.com/szydlaczek/OpenNexusWeb/pull/24))

Add **Termin do (UTC)** to the global directory. Combine the inclusive end of the selected UTC day with kind and status. Reset paging on date changes and omit `dueBefore` when cleared. Verify the [midnight boundary](dev/README.md#activities-directory), undated records and filter retention after writes.

### WEB-20 — Read activity details in the directory (Done, [PR #25](https://github.com/szydlaczek/OpenNexusWeb/pull/25))

Open a validated record via [GET /api/activities/{id}](https://github.com/szydlaczek/OpenNexusApi/blob/151544c12212954f36a40d2104cf5f640dd89f6f/api/src/Modules/Activities/Features/ActivityEndpoints.cs#L21) with only `activities.read`. Show the subject, kind, status, plain-text description and available UTC dates. Reload the same filtered page on return. Check [isolation and revocation](dev/README.md#activity-details) without related lookups.

### WEB-21 — Reopen completed tasks (Done, [PR #26](https://github.com/szydlaczek/OpenNexusWeb/pull/26))

Offer **Otwórz ponownie** only for completed tasks with a granted `reopen` operation. POST only the displayed version and refresh the same filtered page. Require explicit review after conflict or uncertain delivery. Verify [reopening](dev/README.md#task-completion) with only activity read and update permissions.

### WEB-22 — Search the activities directory (Done, [PR #27](https://github.com/szydlaczek/OpenNexusWeb/pull/27))

Apply or clear a literal subject or description fragment on page one. Keep the other filters and retain the applied search through detail navigation and updates. Check [matching and isolation](dev/README.md#activities-directory) with only `activities.read`.

### WEB-23 — Send activity search terms in JSON (Done, [PR #28](https://github.com/szydlaczek/OpenNexusWeb/pull/28))

Use `POST /api/activities/search` for a submitted term, including on refresh and return from details. Keep GET for lists without a term. Verify [request contents and error handling](dev/README.md#activities-directory) without falling back to a URL query.

### WEB-24 — Edit activity basics in global details (Done, [PR #29](https://github.com/szydlaczek/OpenNexusWeb/pull/29))

Edit subject, description and due time through the granted versioned basic-details operation. Preserve untouched timestamps and require explicit reload after conflicts. Verify [editing and return](dev/README.md#activity-details) without customer access.

### WEB-25 — Read contact activities from the directory (Done, [PR #30](https://github.com/szydlaczek/OpenNexusWeb/pull/30))

Open [contact activities](dev/README.md#contact-activities) on demand after a successful contact read. Keep every page and filter scoped to `contactId`. Verify independent activity access without customer lookups and return to the same contacts page.

### WEB-26 — Create a note or task for a contact (Done, [PR #31](https://github.com/szydlaczek/OpenNexusWeb/pull/31))

Reuse the quick form in [contact activities](dev/README.md#contact-activities). Send only the selected contact link. Keep the draft on rejection and distinguish successful creation from denied list access.

### WEB-27 — Read sales opportunities (Done, [PR #32](https://github.com/szydlaczek/OpenNexusWeb/pull/32))

Open **Szanse sprzedaży** from the authenticated menu. Show only the title and status from `GET /api/sales/opportunities` in pages of 20. Verify [isolation and revocation](dev/README.md#sales-opportunities) with only `sales.opportunities.read`.

### WEB-28 — Read opportunity details (Done, [PR #33](https://github.com/szydlaczek/OpenNexusWeb/pull/33))

Open a validated ID from the current page using `GET /api/sales/opportunities/{id}`. Show title, status, plain-text description and expected closing day. Reload the same page on return and check [isolation and revoked access](dev/README.md#sales-opportunities).

### WEB-29 — Filter opportunities by status (Done, [PR #34](https://github.com/szydlaczek/OpenNexusWeb/pull/34))

Send the selected status to the list endpoint before paging. Reset to page one on a change or clear. Preserve the filter when paging, refreshing or returning from details. Verify [filtered totals, empty results and isolation](dev/README.md#sales-opportunities).

### WEB-30 — Read sales pipelines (Done, [PR #35](https://github.com/szydlaczek/OpenNexusWeb/pull/35))

Open “Lejki sprzedaży” with `sales.pipelines.read`. Page through pipeline names, active states and stage names in API order. The list requires no opportunity lookup. Clear results on denial or session change.

### WEB-31 — Open opportunities for a selected pipeline (Done, [PR #36](https://github.com/szydlaczek/OpenNexusWeb/pull/36))

Select a pipeline on the current page. Keep its validated ID in memory and request opportunities with `pipelineId` and the independent `sales.opportunities.read` permission. Preserve the selection across paging, status changes, refresh and detail return. [Verify isolation and explicit clearing](dev/README.md#sales-pipelines).

### WEB-32 — Create an opportunity in an active pipeline (Done, [PR #37](https://github.com/szydlaczek/OpenNexusWeb/pull/37))

Choose an active stage from the current pipeline page and submit a title, amount and currency. Keep the draft after validation or permission errors. Show a confirmed creation independently of access to the refreshed list. [Test creation and revoked access](dev/README.md#creating-an-opportunity).

### WEB-33 — Mark an open opportunity as won (Done, [PR #38](https://github.com/szydlaczek/OpenNexusWeb/pull/38))

Confirm a win from current details when operation metadata advertises the transition. Send only the version and Won status. Reload details after success and require fresh review after conflicts. [Verify permissions and persisted data](dev/README.md#marking-an-opportunity-as-won).

### WEB-34 — Mark an open opportunity as lost (Done, [PR #39](https://github.com/szydlaczek/OpenNexusWeb/pull/39))

Require a reason and explicit confirmation when metadata grants Open → Lost. Display the saved reason as text only on fresh detail reads. [Check validation, revocation and linked data](dev/README.md#marking-an-opportunity-as-lost).

### WEB-35 — Organize sales smoke tests (Done, [PR #40](https://github.com/szydlaczek/OpenNexusWeb/pull/40))

Move the four standalone [sales scenarios](e2e/sales.cjs) into one module. [The smoke entry point](dev/smoke.cjs) still controls execution order, browser sessions and fixture cleanup.

### WEB-36 — Reopen a closed opportunity (Done, [PR #41](https://github.com/szydlaczek/OpenNexusWeb/pull/41))

Confirm Won → Open or Lost → Open from current details when metadata grants both update and reopening. Verify the new version, cleared closing data and stage probability on [fresh reads](dev/README.md#reopening-an-opportunity).

### WEB-37 — Package the static runtime (Done, [PR #42](https://github.com/szydlaczek/OpenNexusWeb/pull/42))

Serve the production shell from a non-root image. Check [SPA routes and disabled login](README.md#static-runtime-image) on loopback.

### WEB-38 — Enable explicit staging identity (Done, [PR #43](https://github.com/szydlaczek/OpenNexusWeb/pull/43))

Verify [HTTPS sign-in and logout](README.md#staging-identity-over-https) with a public configuration, fixed same-origin paths and disposable Keycloak.

### WEB-39 — Exercise the runtime images together (In review)

Check [customer access over HTTPS](README.md#disposable-staging-stack) from a fresh Directory membership through creation, readback and revocation using the Web and API images.

Deletion and a configurable custom fields UI remain out of scope.

## WEB-01 verification

- The home page and Customers preview use standalone routes, the Avero SCSS theme, `AvButton` and `AvMessage`. The preview makes no API calls and contains no customer records.
- `npm ci` installed 312 packages. `npm ls` confirmed the public npm package `avero-ui@0.0.1` resolves its Angular peers to 22.3.3, RxJS to 7.8.2 and Chart.js to 4.6.3.
- `npm run build -- --configuration production` passed (246.42 kB initial bundle). `npm test -- --watch=false` passed all three component tests for fallback routing, navigation and theme switching.
- With `npm start`, Chromium 156 passed the [manual checks](README.md#run-locally) at 320×568, 375×667 and 1280×800. Both routes fit without horizontal scrolling and the console showed no errors.
- The Frontend workflow runs the clean install, production build and component tests on pull requests to `main`. See [README.md](README.md) for local checks.

## WEB-02 verification

- [Local setup and smoke steps](dev/README.md) use Keycloak JS 26.2.5, a public SPA with PKCE, the HTTPS issuer and Directory on [OpenNexusApi 2f93dcc](https://github.com/szydlaczek/OpenNexusApi/commit/2f93dcc32d4827d8045b41e80f0706b98992bfb2). WEB-03 owns filtering and pagination.
- Clean npm install, production build (287.67 kB initial) and 10 tests passed. Chromium 156 at 320 px followed the home link, signed in by email and displayed only the permitted customer with a second tenant fixture in PostgreSQL. Anonymous GET returned 401. Removing customers.read gave 403 on refresh and restoring it gave 200. POST logout returned to sign-in. Advancing the browser clock six minutes hid the list and displayed expiry.
- [Clean Linux browser run](https://github.com/szydlaczek/OpenNexusWeb/actions/runs/49125654433/job/151116690905) passed with the original registry images and the checked-in Compose file. The job ran dev/start.sh against fresh checkouts, verified all eight migration commands and readiness, exercised the same user flow in Chrome and checked removal of temporary credentials on exit and after simulated Python and OpenSSL failures. Windows with WSL2 remains untested.

## WEB-03 verification

- Confirmed [GET /api/customers](https://github.com/szydlaczek/OpenNexusApi/tree/2f93dcc32d4827d8045b41e80f0706b98992bfb2/api/src/Modules/Customers/Features/GetCustomers) with customers.read. The list uses one-based page (1–1,000,000), pageSize 20 (allowed 1–100), optional search (name or email, up to 200 characters) and status (Lead, Active, Inactive). It reads items, page, pageSize and totalCount. Optional customField/customValue filters are outside this slice.
- Imported AvTable from the installed avero-ui/table entry point of npm avero-ui@0.0.1 and checked its Angular metadata and fesm2022/avero-ui-table.mjs against the [paging recipe](https://github.com/szydlaczek/AveroNg/blob/main/skills/avero-ui-build/references/recipes.md#server-side-table-paging). Lazy mode, totalRecords, zero-based pageIndex and onPageChange exist. The template hardcodes “Page”, “Previous page”, “Next page” and “scroll area” without translation inputs. A wrapping list and Polish navigation with AvButton use API page numbers directly.
- npm ci installed 313 packages. Production build passed (291.57 kB initial). All 13 tests passed, including encoded filters, page resets, totals, retry, stale requests and access loss. Both cleanup checks passed. The [browser smoke](dev/smoke.cjs) runs against the disposable API in the PR workflow.

## WEB-04 verification (historical, superseded by WEB-09)

- Checked [Customers](https://github.com/szydlaczek/OpenNexusApi/tree/2f93dcc32d4827d8045b41e80f0706b98992bfb2/api/src/Modules/Customers) at the CI pin. GET by GUID requires customers.read (200), POST customers.create (201), PUT customers.update (200). PUT replaces name, email, phone and status and requires expectedVersion from the detail response. A 409 freezes the draft until explicit reload succeeds. Saving again requires a new submit.
- [PrepareWrite and Read](https://github.com/szydlaczek/OpenNexusApi/blob/2f93dcc32d4827d8045b41e80f0706b98992bfb2/api/src/Modules/Metadata/Services/CustomFieldService.cs#L37-L80) treat omission as empty input. Unconfigured values and active writable optional values can be lost. With a configured schema the server preserves unknown, archived and non-writable values, including hidden ones. A permission change can make a hidden value writable without changing the customer version. The API lacks an atomic preserve-on-omission option or schema/access precondition. Required fields can prevent creation.
- The form never sends customFields. It requires an empty object from the detail GET and **then** isSchemaConfigured=false from GET /api/metadata/entities/customers.customer. Under the [definition history contract](https://github.com/szydlaczek/OpenNexusApi/blob/2f93dcc32d4827d8045b41e80f0706b98992bfb2/api/specs/metadata-custom-fields.md#L36), even archived or hidden definitions count forever. Thus no value could have been hidden at the earlier read. A later customer value change increments version. This blocks all edits in companies with any Customer definition history, even on empty records. To support them, PUT must offer a mode that preserves stored customFields under the same row lock as expectedVersion, regardless of current field permissions.
- Clean npm install (313 packages), production build and 25 tests passed, including API errors, denied access, expiry, unsafe fields, duplicate submit and conflict reload failure. The PR workflow runs the [browser smoke](dev/smoke.cjs) on a disposable local stack.

## WEB-05 verification

- [Frontend run 49129600921](https://github.com/szydlaczek/OpenNexusWeb/actions/runs/49129600921) tested PR head `2b50ec852d61b27d02bff1f44c69f399c1fb9731` merged for CI with WEB-04 on main (`704331e29476b877e0573b2e6f155ae5b47110b1`). The runner checked out `58c786bc1722594ad7703a98b84611ad638ea8ec` and API `2f93dcc32d4827d8045b41e80f0706b98992bfb2`.
- [Verification](https://github.com/szydlaczek/OpenNexusWeb/actions/runs/49129600921/job/151129341436) passed npm ci, the production build and 25 tests. [Chrome on Linux](https://github.com/szydlaczek/OpenNexusWeb/actions/runs/49129600921/job/151129341669) passed the [existing smoke](dev/smoke.cjs) against the local stack after eight migrations. Keycloak login returned the isolated list. Search, filters, paging, Reader denial, validation (400), creation (201), detail (200), a concurrent write and stale save (409), retained draft, explicit reload and fresh save (200), expiry and logout passed. See [reproduction steps](dev/README.md#automated-browser-smoke). The second writer was an API client. The manual two-tab variant and Windows/WSL2 remain unverified.
- WEB-05 retained the WEB-04 guard. The smoke revealed a hidden value at an unchanged version while the editor stayed blocked. A separate direct PUT logged `omitted field retained: false`.
- **Next screen proposal** — read-only Contacts for the selected customer. [CRM-01 is complete](https://github.com/szydlaczek/OpenNexusApi/blob/2f93dcc32d4827d8045b41e80f0706b98992bfb2/ROADMAP.md). Its [contacts list](https://github.com/szydlaczek/OpenNexusApi/blob/2f93dcc32d4827d8045b41e80f0706b98992bfb2/api/specs/contacts-activities.md) already supports `GET /api/contacts?customerId=…` and paging, so users can find people at a customer without introducing another write workflow.

## Development rules

- Keep features in small pull requests. Update this plan with the actual status and test evidence in the change it tracks.
- Use only public exports from the published npm package. No AveroNg changes or package releases are planned. Do not vendor Avero UI source or copy its documentation playground.
- Use API contracts and server-side authorization as the source of truth. Use mock data for tests or clearly labeled demos, not as the production data source.
- Require a green production build and tests for each PR. For each feature, run the browser flow end to end against the real local API with permission and tenant isolation checks. No deployments.

## Sources

- [OpenNexusApi Customers examples](https://github.com/szydlaczek/OpenNexusApi/blob/main/api/src/Host/OpenNexusApi/OpenNexusApi.http)
- [Avero UI on npm](https://www.npmjs.com/package/avero-ui)
- [Avero UI code and component guidance](https://github.com/szydlaczek/AveroNg)
