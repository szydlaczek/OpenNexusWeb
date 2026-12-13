# OpenNexusWeb

OpenNexusWeb is the Angular frontend for [OpenNexusApi](https://github.com/szydlaczek/OpenNexusApi), a modular CRM backend. The frontend and backend are maintained in separate repositories.

## Run locally

WEB-01 provides a responsive Polish CRM shell with standalone Angular routing and an Avero UI theme switch. It runs without a backend. The Customers screen explains when data will be available. Sign-in and customer workflows are planned in [PLAN.md](PLAN.md).

Use Node.js 24.15.0 or later in the 24.x series (tested with 24.22.3) and npm 11. From the repository root, run

```sh
npm ci
npm start
```

Open [localhost:4200](http://localhost:4200/). At a width of 320 CSS pixels, check that the page fits without horizontal scrolling. Follow **Przejdź do klientów** to `/customers`, check the API notice, then use **Strona główna** to return and **Klienci** to reopen the screen. Toggle **Tryb ciemny** twice and verify that the colors change and return to the light theme.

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
