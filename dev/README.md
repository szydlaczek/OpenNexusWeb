# Local Customers acceptance

Use a clean Linux shell, Docker with Compose v2, Bash, OpenSSL 3, Python 3, Chromium, Node 24 and the .NET 10 SDK from the API's global.json. Use a fresh sibling checkout of [OpenNexusApi](https://github.com/szydlaczek/OpenNexusApi) without user JWT overrides. Run these commands from OpenNexusWeb. This disposable stack is for a trusted local machine only.

```sh
git -C ../OpenNexusApi checkout --detach 536bd729be134054b13b575fb300642af901bbc9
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

## Automated browser smoke

Wait for `http://127.0.0.1:4200/` to respond. In a third terminal at the repository root, use installed Google Chrome (Playwright channel `chrome`). The [CI job](../.github/workflows/frontend.yml) uses the same [script](smoke.cjs) with a temporary browser dependency.

```sh
state=/tmp/web02.REPLACE
python3 dev/seed.py "$state" isolation-fixture
npm install --prefix "$state/browser-tools" --ignore-scripts playwright@1.62.1
NODE_PATH="$state/browser-tools/node_modules" node dev/smoke.cjs "$state"
```

Expect exit 0 and the checks below at 320×640. The first session advances the clock six minutes to check expiry. The second repeats login and completes the workflow. Initially only **Demo Web** should be returned despite the second tenant. The script then adds a second local customer, grants the disposable Reader `contacts.read` and checks both contact lists, including page two for Demo Web. It queries the foreign customer ID with the local Reader and expects zero contacts. Removing only `contacts.read` must hide the displayed contacts while allowing return to Customers. The activities check grants only `activities.read` alongside `customers.read`. It checks direct links across two customers, excludes a contact-only note and a foreign tenant, verifies UTC and changes each filter from page two. Revoking `activities.read` clears the rows and still allows return to Customers. The final field check below uses only disposable data. Stop both servers with Ctrl+C after success or failure and start fresh before repeating.

## Quick activity acceptance

From **Aktywności** choose **Dodaj aktywność**. The smoke checks two independent 403 responses on the disposable Reader. The form submits without `activities.create`, then a direct POST with the same body and session omits only the `customers.read` grant. With both permissions, two clicks produce one POST and one new task. Check 201 and Location, success under a Call filter, refresh and the unfiltered count. A required activity field added last forces 400 and leaves the note draft intact.

The [API input](https://github.com/szydlaczek/OpenNexusApi/blob/536bd729be134054b13b575fb300642af901bbc9/api/src/Modules/Activities/Contracts/ActivityContracts.cs) uses a nonblank string `subject` (200), nullable string `description` (4000), string `kind` (Note or Task here), initial string `status` (Planned or InProgress), and a nullable Guid `customerId` required by this screen. Optional `dueAt`, `startsAt` and `endsAt` are DateTimeOffset values normalized to UTC. An end requires a start and cannot precede it. Quick create sends only the due time or null. Past dates are valid. In Europe/Warsaw the smoke rejects a skipped spring minute and verifies summer conversion. Repeated local times use the earlier instant. No contact, custom fields or server-managed properties are submitted. The form blocks concurrent submits. After an uncertain result, check the list before manually trying again because POST has no documented idempotency guarantee.

## Manual browser checks

In a third terminal, open a separate Chromium profile trusting the generated localhost key only for this run. Read the temporary password privately from `$state/password`. Keep the state directory, including the imported realm, outside the repository. Never share its contents.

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

## Trust boundary

The development build enables the public web client only on http://127.0.0.1:4200. The callback is /callback and POST logout returns to /customers. Keycloak JS handles authorization code exchange with S256 PKCE. Only same-origin customer requests, the fixed /api/contacts and /api/activities lists and POST /api/activities with a validated customer UUID and the fixed /api/metadata/entities/customers.customer/operations check carry a bearer token. The development proxy forwards them to http://127.0.0.1:5080 without following redirects.

The API uses HTTPS metadata and signing keys from https://localhost:8443/realms/web. Both Audience and ValidAudience are opennexus-api. The generated certificate lasts one day. A fixed mapper signs one random test company UUID as tenant_id. The SPA cannot select a company. The tenant creation ID in seed.py is only for Directory provisioning.

A separate confidential service client has no interactive login. Its generated secret stays local. Only its issuer and subject are configured for provisioning. It creates the company as Owner, a Reader role with customers.read, the membership for the imported Keycloak user UUID (sub) and a sample customer through authenticated API calls. Email is only a login identifier. Directory resolves current access on each request.

## Windows with WSL2

This is a Linux workflow. The following WSL2 setup is unverified on Windows. Use [Docker Desktop with Linux containers and WSL integration](https://docs.docker.com/desktop/features/wsl/) enabled for your distribution. Clone both repositories side by side under the Linux home directory (for example ~/src) using Git inside WSL with LF line endings. Install the Linux tools listed above in that distribution, including a Chromium browser that runs under [WSLg](https://learn.microsoft.com/en-us/windows/wsl/tutorials/gui-apps).

Run all three terminals in the same WSL distribution. Before starting, check that `docker info`, `docker compose version`, `dotnet --version` (from OpenNexusApi/api), `node --version` and `chromium --version` work there. Use the Linux Chromium command above so that the disposable profile and certificate pin stay in WSL. If the browser executable has a different name, substitute that name. If WSLg or Docker integration is unavailable, use a Linux host. Keep all bindings on loopback and avoid installing the temporary certificate system-wide.

Run `bash dev/test-cleanup.sh` to check cleanup on Python and OpenSSL failures without starting Docker.
