import { createPrismaClient } from '../infrastructure/prisma.ts';
import { createStaffAuthService } from '../modules/auth/staff-auth.ts';

const databaseUrl = process.env.DATABASE_URL;
const email = process.env.CRM_ADMIN_EMAIL;
const password = process.env.CRM_ADMIN_PASSWORD;

if (!databaseUrl || !email || !password) {
  throw new Error('Set DATABASE_URL, CRM_ADMIN_EMAIL, and CRM_ADMIN_PASSWORD in the private server environment');
}

const db = createPrismaClient(databaseUrl);
try {
  await db.$connect();
  const user = await createStaffAuthService(db).createAdmin(email, password);
  console.info('Admin account created', { email: user.email });
} finally {
  await db.$disconnect();
}
