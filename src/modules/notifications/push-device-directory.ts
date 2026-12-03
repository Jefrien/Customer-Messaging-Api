import { createHash } from 'node:crypto';
import type { PrismaClient } from '../../generated/prisma/client.ts';

export type PushDevicePlatform = 'ANDROID' | 'IOS';

function hashToken(token: string) {
  return createHash('sha256').update(token).digest('hex');
}

export function createPushDeviceDirectory(db: PrismaClient) {
  return {
    async register(userId: string, token: string, platform: PushDevicePlatform) {
      const tokenHash = hashToken(token);
      await db.staffPushDevice.upsert({
        where: { tokenHash },
        create: { userId, tokenHash, token, platform },
        update: { userId, token, platform, lastSeenAt: new Date() },
      });
    },

    async remove(userId: string, token: string) {
      await db.staffPushDevice.deleteMany({ where: { userId, tokenHash: hashToken(token) } });
    },

    async all() {
      return db.staffPushDevice.findMany({
        select: { token: true, tokenHash: true },
        orderBy: { lastSeenAt: 'desc' },
      });
    },

    async removeInvalidTokens(tokenHashes: string[]) {
      if (tokenHashes.length === 0) return;
      await db.staffPushDevice.deleteMany({ where: { tokenHash: { in: tokenHashes } } });
    },
  };
}

export type PushDeviceDirectory = ReturnType<typeof createPushDeviceDirectory>;
