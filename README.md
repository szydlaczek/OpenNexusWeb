# OpenNexusWeb

OpenNexusWeb is the Angular frontend for [OpenNexusApi](https://github.com/szydlaczek/OpenNexusApi), a modular CRM backend. The frontend and backend are maintained in separate repositories.

## Run locally

OpenNexusWeb uses standalone Angular routes and an Avero UI theme switch. The shell runs without a backend. For email sign-in and the searchable customer list, see [the local Keycloak setup](dev/README.md).

Use Node.js 24.15.0 or later in the 24.x series (tested with 24.22.3) and npm 11. From the repository root, run

```sh
npm ci
npm start
```

Open [127.0.0.1:4200](http://127.0.0.1:4200/). At a width of 320 CSS pixels, check that the page fits without horizontal scrolling. Follow **Przejdź do klientów** to `/customers`, check the sign-in prompt, then use **Strona główna** to return and **Klienci** to reopen the screen. Toggle **Tryb ciemny** twice and verify that the colors change and return to the light theme.

## Static runtime image

The image serves the Angular shell with sign-in disabled by default. Staging sign-in requires HTTPS and the explicit public configuration below. The separate development login remains restricted to the development build at `http://127.0.0.1:4200`.

From a clean checkout, build the production assets before packaging them. Docker receives only the selected browser files and the Nginx configuration. No credentials, build arguments or environment configuration are needed.

```sh
npm ci
npm run build -- --configuration production
bash runtime/smoke.sh
docker build -t opennexus-web:local .
docker run --rm --read-only --tmpfs /tmp:rw,noexec,nosuid,size=16m --cap-drop ALL \
  --security-opt no-new-privileges -p 127.0.0.1:8080:8080 opennexus-web:local
```

Open [Customers](http://127.0.0.1:8080/customers) directly to check the unavailable login message. The non-root server listens on port 8080. It serves the SPA for client routes and returns 404 for missing assets and reserved `/api` and `/auth` paths. The HTTP smoke uses a temporary loopback port and removes its container. CI also runs `bash runtime/smoke.sh --browser` with Playwright and Chrome to verify navigation and the disabled login.

## Staging identity over HTTPS

Mount a read-only public file at `/srv/web/staging.json` in the image. Serve it as JSON at `/staging.json` without authentication or redirects. Use exactly these keys, replacing the sample identifiers with the public realm and client names.

```json
{"enabled":true,"realm":"sample","clientId":"panel"}
```

Identifiers are 1–64 ASCII letters, digits, underscores or hyphens, starting with a letter or digit. Missing, disabled, malformed or extra settings leave login disabled. Never put secrets, certificates, credentials, URLs or tokens in this file. Query parameters cannot supply settings. The production build excludes the local development identity module.

- Let `O` be the exact public HTTPS origin, including any non-default port. Use a trusted certificate with the IP address in its SAN for IP-based access. Accept only the configured Host at the edge. Terminate TLS there, replace forwarded headers from clients and restrict trusted proxies.
- Route `O/auth/` to Keycloak with the prefix preserved and its external hostname set to `O/auth`. Route `O/api/` to the API with the prefix and Authorization header preserved. Keep tokens, codes, bodies and sensitive query parameters out of logs. Serve other paths including `/callback` from the Web image. Without external routes the image returns 404 for both service prefixes.
- Configure a public OpenID Connect client with standard authorization code flow, PKCE S256, fragment response mode, no implicit flow or password grant. Register only `O/callback` for login, `O/customers` for post-logout redirect and `O` for Web Origins. Logout uses POST. For the loopback test these URIs are `https://127.0.0.1:18443/callback` and `https://127.0.0.1:18443/customers`.
- **Keep the issuer stable.** The API must validate the exact issuer `O/auth/realms/<realm>` and its API audience. Directory matches the exact issuer and subject (`iss`, `sub`). Replacing an IP with a domain changes the issuer. Plan an explicit identity and membership migration before switching, even when the realm and usernames stay the same.

The browser smoke also needs Docker, OpenSSL, curl and free loopback port 18443. It runs the production image and a disposable HTTPS Keycloak behind a test-only TLS proxy. Chrome trusts only the additional ephemeral certificate key via an SPKI pin. It checks malformed settings, HTTP rejection, sign-in, issuer, same-origin bearer delivery and logout. Without an API checkout argument, the API request deliberately receives 404.

### Disposable staging stack

The Linux CI job runs the same browser test with [OpenNexusApi #38](https://github.com/szydlaczek/OpenNexusApi/blob/8e39a55cfdcf2c4499b225c2c7063efcbafdac41/api/specs/staging-image.md). After the production build, use a clean sibling checkout at that commit, the SDK from its global.json, Python 3, Google Chrome and Playwright 1.62.1 on NODE_PATH. Reserve loopback ports 8443 and 5080 as well as 18443.

```sh
bash runtime/smoke.sh --browser ../OpenNexusApi/api
```

The test creates fresh PostgreSQL and RabbitMQ containers, applies eight offline migration scripts and runs the API image with `resources setup` before starting the Staging host. The API shares Keycloak's network namespace so HTTPS discovery and JWKS use the exact browser issuer `https://127.0.0.1:18443/auth/realms/web` directly. Only the test containers use the disposable trust bundle and webhook key. The test edge replaces forwarded headers and routes Chrome requests on the same origin.

A temporary service identity provisions a tenant and a membership for the generated subject with only customer read and create. Chrome checks the tenant, issuer, subject and API audience, creates a customer once, reads it back and observes 403 after revocation. A single Docker memory sample covers the five running containers after logout. It excludes Chrome, the Node edge, build and setup processes, and cannot establish peak demand or server capacity. This test does not exercise a cluster ingress, persistent key recovery or message delivery.

## Verify the workspace

```sh
npm run build -- --configuration production
npm test -- --watch=false
npm view avero-ui@0.0.1 peerDependencies --registry=https://registry.npmjs.org
npm ls avero-ui @angular/core @angular/common @angular/forms @angular/router rxjs chart.js
```

The app pins [Avero UI](https://www.npmjs.com/package/avero-ui) to `0.0.1` and imports `AvButton` from `avero-ui/button`, `AvMessage` from `avero-ui/message` and the global SCSS theme from `avero-ui/styles/theme`. Its peers require Angular core, common, forms and router `^22.3.0`, RxJS `^7.8.0` and Chart.js `^4.5.1`. Commit `package-lock.json` with any dependency changes.

See [the OpenNexus roadmap](https://github.com/szydlaczek/OpenNexusApi/blob/main/ROADMAP.md) for backend capabilities and the planned frontend work.

## License

See [LICENSE](LICENSE).
