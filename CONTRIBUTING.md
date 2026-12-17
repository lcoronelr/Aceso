# Contributing

Fork the project, create a branch, install dependencies, and run `pnpm setup`.
Use generated local credentials, synthetic visitors, and the [demo](docs/demo.md) to
understand the workflow. Start with [customization](docs/customization.md).

Run lint, typecheck, unit tests, setup tests, formatting, and a build. For account,
permission, database, or admission changes also run relevant integration/browser tests
against isolated test databases. Explain the behavior change and checks in your pull request.

Never submit `.env`, `.local`, database/Redis snapshots, real personal data, token-bearing
links, private hostnames, or screenshots containing credentials. Public test fixtures are
not installation credentials. Keep local secrets outside version control.

Preserve server-side permissions, transaction boundaries, and audit behavior. Update both
dictionaries for new UI text; update notice version constants when consent wording changes.
Document migration and configuration changes for people upgrading their own installations.

Contributions are distributed under the [MIT license](LICENSE). Dependency licenses remain
applicable. For vulnerabilities, use private reporting if the fork owner has configured it;
do not post exploit details or credentials in public issues.
