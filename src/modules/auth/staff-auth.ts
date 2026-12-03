import { createHash, randomBytes, scrypt, timingSafeEqual } from 'node:crypto';
import type { PrismaClient } from '../../generated/prisma/client.ts';

const sessionDays = 30;
const passwordBytes = 64;
const emailPattern = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function derivePassword(password: string, salt: Buffer): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    scrypt(password, salt, passwordBytes, (error, key) => {
      if (error) reject(error);
      else resolve(key as Buffer);
    });
  });
}

async function hashPassword(password: string) {
  const salt = randomBytes(16);
  const derived = await derivePassword(password, salt);
  return `scrypt$${salt.toString('hex')}$${derived.toString('hex')}`;
}

async function verifyPassword(password: string, encoded: string) {
  const [algorithm, saltHex, expectedHex] = encoded.split('$');
  if (algorithm !== 'scrypt' || !/^[a-f0-9]{32}$/.test(saltHex ?? '') || !/^[a-f0-9]{128}$/.test(expectedHex ?? '')) {
    return false;
  }

  const actual = await derivePassword(password, Buffer.from(saltHex, 'hex'));
  const expected = Buffer.from(expectedHex, 'hex');
  return timingSafeEqual(actual, expected);
}

function tokenDigest(token: string) {
  return createHash('sha256').update(token).digest('hex');
}

function normalizeEmail(email: string) {
  return email.trim().toLowerCase();
}

export function createStaffAuthService(db: PrismaClient) {
  // Keep failed logins for unknown addresses close to the cost of a real password check.
  const dummyPasswordHash = `scrypt$${'00'.repeat(16)}$${'00'.repeat(passwordBytes)}`;

  return {
    async createAdmin(emailInput: string, password: string) {
      const email = normalizeEmail(emailInput);
      if (!emailPattern.test(email) || email.length > 254) {
        throw new Error('Admin email is invalid');
      }
      if (password.length < 14 || password.length > 128) {
        throw new Error('Admin password must contain 14 to 128 characters');
      }

      return db.staffUser.create({
        data: { email, passwordHash: await hashPassword(password) },
        select: { id: true, email: true, active: true, createdAt: true },
      });
    },

    async login(emailInput: string, password: string) {
      const email = normalizeEmail(emailInput);
      const user = await db.staffUser.findUnique({ where: { email } });
      const passwordMatches = await verifyPassword(password, user?.passwordHash ?? dummyPasswordHash);
      if (!user || !user.active || !passwordMatches) {
        return undefined;
      }

      const token = randomBytes(32).toString('base64url');
      const expiresAt = new Date(Date.now() + sessionDays * 24 * 60 * 60 * 1_000);
      await db.staffSession.create({
        data: { tokenHash: tokenDigest(token), userId: user.id, expiresAt },
      });
      return {
        token,
        expiresAt,
        user: { id: user.id, email: user.email, role: 'ADMIN' as const },
      };
    },

    async authenticate(token: string) {
      if (!/^[A-Za-z0-9_-]{43}$/.test(token)) return undefined;
      const session = await db.staffSession.findUnique({
        where: { tokenHash: tokenDigest(token) },
        include: { user: { select: { id: true, email: true, active: true } } },
      });
      if (!session || session.revokedAt || session.expiresAt <= new Date() || !session.user.active) {
        return undefined;
      }
      return { id: session.user.id, email: session.user.email, role: 'ADMIN' as const };
    },

    async logout(token: string) {
      if (!/^[A-Za-z0-9_-]{43}$/.test(token)) return;
      await db.staffSession.updateMany({
        where: { tokenHash: tokenDigest(token), revokedAt: null },
        data: { revokedAt: new Date() },
      });
    },
  };
}
