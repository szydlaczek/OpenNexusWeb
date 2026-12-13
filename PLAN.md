# OpenNexusWeb development plan

The first milestone is an authenticated Customers workflow backed by OpenNexusApi. Keep this plan in the frontend repository and use the [backend roadmap](https://github.com/szydlaczek/OpenNexusApi/blob/main/ROADMAP.md) for backend priorities and contracts.

| ID | Status | Deliverable | Acceptance |
| --- | --- | --- | --- |
| WEB-01 | Done ([PR #2](https://github.com/szydlaczek/OpenNexusWeb/pull/2)) | Angular workspace with standalone routing, SCSS, a small responsive shell, and `avero-ui` from npm. Start with the verified `avero-ui@0.0.1`; check its peer dependencies against the chosen Angular version and commit the npm lockfile. | A clean checkout passes `npm ci`, the production build, and the first component tests. The shell renders an actual Avero component and is usable at mobile width. |
| WEB-02 | In review | API configuration and sign-in using an external OIDC provider supported by the backend. Confirm the provider, development origins, and how the signed access token receives tenant context before wiring real sign-in. | A real signed-in user can reach the API and use an allowed tenant. Expired sessions and denied access are handled visibly. No secrets or long-lived tokens are committed, and the frontend does not choose tenant scope using arbitrary headers or request bodies. |
| WEB-03 | Planned | Customers list using server-side search, status filtering and pagination through `GET /api/customers`. Verify parameter names and response shapes against the backend contract. | Search uses the real API, resets pagination when filters change, and ignores superseded responses. Loading, no results, and errors each have a visible state. |
| WEB-04 | Planned | Customer create and edit forms using `POST /api/customers`, `GET /api/customers/{id}`, and `PUT /api/customers/{id}`. | API validation errors appear on the form. Updates use the version read from the API; HTTP 409 offers a reload without silently overwriting the record. Do not send unsupported or hidden custom fields on edit. |
| WEB-05 | Planned | Verify and document the first end-to-end slice, then choose the next screen. | CI builds and tests from the lockfile. A smoke test against the development API verifies sign-in, listing, creation, and editing. Record how to reproduce it and any remaining gaps. |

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

## Development rules

- Keep features in small pull requests. Update this plan with the actual status and test evidence in the change it tracks.
- Prefer the npm package's public exports. Do not vendor Avero UI source or copy its documentation playground.
- Use API contracts and server-side authorization as the source of truth. Use mock data for tests or clearly labeled demos, not as the production data source.
- Defer deletion, configurable Custom Fields UI, Contacts, Activities, and Sales until the first Customers workflow is verified.

## Sources

- [OpenNexusApi Customers examples](https://github.com/szydlaczek/OpenNexusApi/blob/main/api/src/Host/OpenNexusApi/OpenNexusApi.http)
- [Avero UI on npm](https://www.npmjs.com/package/avero-ui)
- [Avero UI code and component guidance](https://github.com/szydlaczek/AveroNg)
