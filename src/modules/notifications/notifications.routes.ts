import type { FastifyPluginAsync } from 'fastify';
import type { createStaffAuthService } from '../auth/staff-auth.ts';
import type { PushDeviceDirectory } from './push-device-directory.ts';

export interface NotificationsRoutesOptions {
  auth: ReturnType<typeof createStaffAuthService>;
  devices: PushDeviceDirectory;
}

const tokenBody = {
  type: 'object',
  required: ['token'],
  properties: { token: { type: 'string', minLength: 32, maxLength: 4096 } },
  additionalProperties: false,
};

function sessionToken(authorization: string | undefined) {
  return /^Bearer ([A-Za-z0-9_-]{43})$/i.exec(authorization ?? '')?.[1];
}

export const notificationsRoutes: FastifyPluginAsync<NotificationsRoutesOptions> = async (app, { auth, devices }) => {
  app.addHook('onRequest', async (request, reply) => {
    const token = sessionToken(request.headers.authorization);
    if (!token || !await auth.authenticate(token)) {
      return reply.header('WWW-Authenticate', 'Bearer').code(401).send({ message: 'An administrator session is required' });
    }
  });

  app.post<{ Body: { token: string; platform: 'ANDROID' | 'IOS' } }>(
    '/notifications/devices',
    {
      schema: {
        body: {
          ...tokenBody,
          required: ['token', 'platform'],
          properties: { ...tokenBody.properties, platform: { type: 'string', enum: ['ANDROID', 'IOS'] } },
        },
      },
    },
    async (request, reply) => {
      const token = sessionToken(request.headers.authorization)!;
      const user = await auth.authenticate(token);
      if (!user) return reply.code(401).send({ message: 'An administrator session is required' });
      await devices.register(user.id, request.body.token, request.body.platform);
      return reply.code(204).send();
    },
  );

  app.delete<{ Body: { token: string } }>(
    '/notifications/devices',
    { schema: { body: tokenBody } },
    async (request, reply) => {
      const token = sessionToken(request.headers.authorization)!;
      const user = await auth.authenticate(token);
      if (!user) return reply.code(401).send({ message: 'An administrator session is required' });
      await devices.remove(user.id, request.body.token);
      return reply.code(204).send();
    },
  );
};
