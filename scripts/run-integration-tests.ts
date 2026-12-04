import { spawnSync } from 'node:child_process';
import { readdirSync } from 'node:fs';
import { resolve } from 'node:path';

const databaseUrl = process.env.TEST_DATABASE_URL;
if (!databaseUrl) {
  throw new Error('Set TEST_DATABASE_URL to a dedicated MySQL database ending in _test.');
}

const parsedUrl = new URL(databaseUrl);
const databaseName = decodeURIComponent(parsedUrl.pathname.slice(1));
if (parsedUrl.protocol !== 'mysql:' || !databaseName.toLowerCase().endsWith('_test')) {
  throw new Error('Integration tests require a MySQL database whose name ends in _test.');
}

const environment = { ...process.env, DATABASE_URL: databaseUrl };
const prismaCli = resolve('node_modules/prisma/build/index.js');
const generation = spawnSync(process.execPath, [prismaCli, 'generate'], { env: environment, stdio: 'inherit' });
if (generation.error) throw generation.error;
if (generation.status !== 0) process.exit(generation.status ?? 1);

const migration = spawnSync(process.execPath, [prismaCli, 'migrate', 'deploy'], { env: environment, stdio: 'inherit' });
if (migration.error) throw migration.error;
if (migration.status !== 0) process.exit(migration.status ?? 1);

const testFiles = readdirSync('tests')
  .filter((name) => name.endsWith('.integration.test.ts'))
  .map((name) => resolve('tests', name));
if (testFiles.length === 0) throw new Error('No integration test files were found.');

const result = spawnSync(process.execPath, ['--test', ...testFiles], { env: environment, stdio: 'inherit' });
if (result.error) throw result.error;
process.exit(result.status ?? 1);
