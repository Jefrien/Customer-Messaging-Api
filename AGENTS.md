# Repository Guidelines

## Project Structure

This Node.js package is in its initial scaffold. The root `package.json` declares Fastify, enables ES modules, and names `index.js` as the entry point. The entry point and directories for source modules, tests, and static assets have yet to be added. Keep dependency changes in `package.json` and `pnpm-lock.yaml`, and leave the generated `node_modules/` directory out of commits.

## Development Commands

- Use pnpm `12.25.1`, the version pinned in `package.json`.
- Run `pnpm install` to install dependencies and update the lockfile. The current lockfile is missing the Fastify dependency declared in the manifest, so review the resulting diff before committing.
- Run `node --check path/to/file.js` to check JavaScript syntax while adding source files. Build, start, and development scripts have yet to be defined.

## Coding Style and Naming

Use ES module syntax with `import` and `export`. For new JavaScript, use two-space indentation, camelCase for functions and variables, and kebab-case for module filenames, such as `webhook-handler.js`. The scaffold has no configured formatter or linter.

## Testing

The current `pnpm test` script exits with a placeholder error. The project has yet to adopt a test framework or coverage threshold. When adding application behavior, include focused tests for successful requests and relevant failure cases. Use descriptive filenames such as `webhook-handler.test.js` and document how to run the tests when introducing a runner.

## Commits and Pull Requests

Git history is unavailable in this checkout. Use concise, imperative commit subjects, such as `Add webhook request validation`. In pull requests, describe the behavior change and how you verified it. Link the relevant issue when available and include screenshots for visible changes.
