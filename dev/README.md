# Local sign-in and customer list

Use a clean Linux shell, Docker with Compose v2, Bash, OpenSSL 3, Python 3, Chromium, Node 24 and the .NET 10 SDK from the API's global.json. Use a fresh sibling checkout of [OpenNexusApi](https://github.com/szydlaczek/OpenNexusApi) without user JWT overrides. Run these commands from OpenNexusWeb. This disposable stack is for a trusted local machine only.

```sh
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

Seed once per fresh stack. In a third terminal, open a separate Chromium profile trusting the generated localhost key only for this run. Read the temporary password privately from `$state/password`. Keep the state directory, including the imported realm, outside the repository. Never share its contents.

```sh
state=/tmp/web02.REPLACE
pin=$(openssl x509 -in "$state/tls.crt" -pubkey -noout | openssl pkey -pubin -outform DER | openssl dgst -sha256 -binary | openssl base64 -A)
chromium --user-data-dir="$state/browser" --ignore-certificate-errors-spki-list="$pin" http://127.0.0.1:4200/
```

1. Check that `curl -i http://127.0.0.1:4200/api/customers` gives 401. Follow **Przejdź do klientów** and **Zaloguj się**. Enter `dev@example.test` and the password on Keycloak. Expect **Demo Web** at /customers.
2. Run `python3 dev/seed.py "$state" deny` and click **Odśwież**. Expect a permission warning. Repeat with `allow` and refresh to recover without signing in again.
3. Click **Wyloguj się** and check that the list disappears and sign-in returns. Access tokens live only in memory. Reloading requires sign-in. Expiry also clears access and prompts for sign-in.
4. Close Chromium and stop both terminals with Ctrl+C. The launcher removes its Compose project, volumes and temporary files on exit. After an abrupt shutdown, check for leftover containers and private files before restarting.

The CI smoke test uses a fresh stack. After the access checks it runs `python3 dev/seed.py "$state" paging-fixture` once. Search for **Paging** (22 results), choose **Aktywny** (21), then **Następna** (Paging 21). Choose **Nieaktywny** to return to page 1 (Paging 22).

On that disposable stack the smoke then opens **Dodaj klienta** and checks that Reader gets 403. The writer-fixture temporarily adds customers.create and customers.update to the generated Directory role. The browser checks an invalid email, creates an inactive Paging 23, opens **Edytuj**, and keeps a draft while a second client updates the same record. The browser checks 409, explicit reload, then saves Paging 24 with the fresh version and unchanged contact details.

Last, the disposable stack creates a hidden optional field and a synthetic Paging 25. The browser verifies the editor stays blocked when a role gains field access. A separate direct PUT on this fixture records whether omission loses the value. Run only on a fresh stack because archiving a field retains schema history. The smoke restores Reader in a finally block before logout.

## Trust boundary

The development build enables the public web client only on http://127.0.0.1:4200. The callback is /callback and POST logout returns to /customers. Keycloak JS handles authorization code exchange with S256 PKCE. Only same-origin customer requests and the fixed /api/metadata/entities/customers.customer check carry a bearer token. The development proxy forwards them to http://127.0.0.1:5080 without following redirects.

The API uses HTTPS metadata and signing keys from https://localhost:8443/realms/web. Both Audience and ValidAudience are opennexus-api. The generated certificate lasts one day. A fixed mapper signs one random test company UUID as tenant_id. The SPA cannot select a company. The tenant creation ID in seed.py is only for Directory provisioning.

A separate confidential service client has no interactive login. Its generated secret stays local. Only its issuer and subject are configured for provisioning. It creates the company as Owner, a Reader role with customers.read, the membership for the imported Keycloak user UUID (sub) and a sample customer through authenticated API calls. Email is only a login identifier. Directory resolves current access on each request.

## Windows with WSL2

This is a Linux workflow. The following WSL2 setup is unverified on Windows. Use [Docker Desktop with Linux containers and WSL integration](https://docs.docker.com/desktop/features/wsl/) enabled for your distribution. Clone both repositories side by side under the Linux home directory (for example ~/src) using Git inside WSL with LF line endings. Install the Linux tools listed above in that distribution, including a Chromium browser that runs under [WSLg](https://learn.microsoft.com/en-us/windows/wsl/tutorials/gui-apps).

Run all three terminals in the same WSL distribution. Before starting, check that `docker info`, `docker compose version`, `dotnet --version` (from OpenNexusApi/api), `node --version` and `chromium --version` work there. Use the Linux Chromium command above so that the disposable profile and certificate pin stay in WSL. If the browser executable has a different name, substitute that name. If WSLg or Docker integration is unavailable, use a Linux host. Keep all bindings on loopback and avoid installing the temporary certificate system-wide.

Run `bash dev/test-cleanup.sh` to check cleanup on Python and OpenSSL failures without starting Docker.
