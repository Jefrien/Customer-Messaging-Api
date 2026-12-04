# Repository Guidelines

## Project Structure

The API and worker are TypeScript ES modules under `src/`, grouped by domain in `src/modules/`. The Prisma schema and MySQL migrations live in `prisma/`. The React dashboard and Capacitor mobile client are separate Vite apps in `apps/dashboard/` and `apps/mobile/`. Backend unit tests are in `tests/`; they use Node's built-in test runner and run against fakes rather than production services.

## Development Commands

- Use pnpm `12.25.1`, pinned in `package.json`.
- `pnpm install --frozen-lockfile` installs the API dependencies.
- `pnpm dev` runs the API locally; `pnpm worker` starts the background worker.
- `pnpm build` generates Prisma Client and compiles the API.
- `pnpm --dir apps/dashboard dev` and `pnpm --dir apps/mobile dev` start the respective Vite apps.
- `pnpm --dir apps/dashboard build` and `pnpm --dir apps/mobile build` create production bundles.
- `pnpm db:migrate` applies pending MySQL migrations.

## Coding Style

Use TypeScript with ES module `import`/`export`, strict typing, two-space indentation, camelCase for variables/functions, and kebab-case module filenames. Keep business logic in domain services and HTTP concerns in routes/controllers. Avoid logging secrets or customer message contents.

## Testing

Run `pnpm test` for unit tests and `pnpm typecheck` to type-check source, tests, and scripts. `pnpm test:integration` applies migrations and runs MySQL integration tests; set `TEST_DATABASE_URL` to a dedicated database ending in `_test`. Tests use `node:test` and live in `tests/*.test.ts`. Keep Meta/OpenAI calls out of tests; use fakes for unit coverage and a disposable MariaDB database for integration coverage. The deploy workflow runs all checks before publishing.

## Commits and Pull Requests

Use concise, imperative commit subjects, such as `Add webhook request validation`. Describe behavior changes and verification in pull requests, link related issues when available, and include screenshots for visible UI changes. Never commit `.env`, credentials, or generated `node_modules/` content.
