# OpenNexusWeb

OpenNexusWeb is the Angular frontend for [OpenNexusApi](https://github.com/szydlaczek/OpenNexusApi), a modular CRM backend. The frontend and backend are maintained in separate repositories.

## Project status

This repository is being initialized. The Angular app, API integration, and local setup commands are not available yet.

## Frontend plan

See [PLAN.md](PLAN.md) for the implementation sequence and acceptance checks.

- Build the app with standalone Angular components and Angular Router.
- Install [Avero UI](https://github.com/szydlaczek/AveroNg) from npm and lock the version in the frontend. The component source stays in AveroNg.
- Start with the Customers screen: a searchable, paginated list with create and edit forms backed by OpenNexusApi.
- Use the backend's existing authentication, tenant boundaries, and permissions for access to CRM data.

See [the OpenNexus roadmap](https://github.com/szydlaczek/OpenNexusApi/blob/main/ROADMAP.md) for backend capabilities and the planned frontend work.

## License

See [LICENSE](LICENSE).
