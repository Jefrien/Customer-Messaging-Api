import { PrismaMariaDb } from '@prisma/adapter-mariadb';
import { PrismaClient } from '../generated/prisma/client.ts';

export function createPrismaClient(databaseUrl: string) {
  const url = new URL(databaseUrl);
  if (url.protocol !== 'mysql:' || !url.hostname || url.pathname.length < 2) {
    throw new Error('DATABASE_URL must be a MySQL connection URL with a database name');
  }

  return new PrismaClient({
    adapter: new PrismaMariaDb({
      host: url.hostname.replace(/^\[|\]$/g, ''),
      port: url.port ? Number(url.port) : 3306,
      user: decodeURIComponent(url.username),
      password: decodeURIComponent(url.password),
      database: decodeURIComponent(url.pathname.slice(1)),
      ssl: url.searchParams.get('sslaccept') === 'strict' ? { rejectUnauthorized: true } : undefined,
    }),
  });
}
