import { Prisma } from '../generated/prisma/client.ts';

export function errorDetails(error: unknown) {
  const name = error instanceof Error ? error.name : 'UnknownError';
  if (!(error instanceof Prisma.PrismaClientKnownRequestError)) {
    return { name };
  }

  const driverError = error.meta?.driverAdapterError;
  const cause = driverError instanceof Error ? driverError.cause : undefined;
  const databaseCode = cause && typeof cause === 'object' && 'originalCode' in cause
    ? cause.originalCode
    : error.meta?.code;

  return {
    name,
    prismaCode: error.code,
    databaseCode: typeof databaseCode === 'string' || typeof databaseCode === 'number'
      ? databaseCode
      : undefined,
  };
}
