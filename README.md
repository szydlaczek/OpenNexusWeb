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

This image serves the Angular shell only. Sign-in is disabled in the production build. It cannot access CRM data. The existing development login remains restricted to the local development server.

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

The next PR will cover staging identity on HTTPS with explicit public realm and client settings, fixed same-origin `/auth` and `/api` paths, and tests against disposable Keycloak. Missing or invalid settings must leave authentication disabled. Routing, TLS, publication and deployment are separate work.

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
