import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { dirname, extname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { randomUUID } from 'node:crypto';
import type { FastifyPluginAsync } from 'fastify';
import type { createStaffAuthService } from '../auth/staff-auth.ts';

const maximumImageBytes = 5 * 1024 * 1024;
const mimeTypes = new Map([
  ['image/jpeg', { extension: '.jpg', signature: (bytes: Buffer) => bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff }],
  ['image/png', { extension: '.png', signature: (bytes: Buffer) => bytes.length >= 8 && bytes.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10])) }],
  ['image/webp', { extension: '.webp', signature: (bytes: Buffer) => bytes.length >= 12 && bytes.toString('ascii', 0, 4) === 'RIFF' && bytes.toString('ascii', 8, 12) === 'WEBP' }],
]);
const extensions = new Map([...mimeTypes].map(([type, details]) => [details.extension, type]));
const defaultDirectory = join(dirname(fileURLToPath(import.meta.url)), '..', '..', '..', 'storage', 'product-media');

interface ProductMediaOptions {
  auth: ReturnType<typeof createStaffAuthService>;
  directory?: string;
  publicBaseUrl: string;
}

function getMimeType(bytes: Buffer) {
  for (const [mimeType, details] of mimeTypes) if (details.signature(bytes)) return mimeType;
  return undefined;
}

function authorized(authorization: string | undefined) {
  const token = /^Bearer ([A-Za-z0-9_-]{43})$/i.exec(authorization ?? '')?.[1];
  return token;
}

export const productMediaRoutes: FastifyPluginAsync<ProductMediaOptions> = async (app, { auth, directory, publicBaseUrl }) => {
  const storageDirectory = directory || process.env.AGENT_PRODUCT_MEDIA_DIR || defaultDirectory;
  let baseUrl: string;
  try {
    const parsed = new URL(publicBaseUrl);
    if (parsed.protocol !== 'https:' || parsed.username || parsed.password || parsed.search || parsed.hash) throw new Error();
    baseUrl = parsed.toString().replace(/\/$/, '');
  } catch {
    throw new Error('AGENT_PRODUCT_MEDIA_PUBLIC_BASE_URL must be a public HTTPS URL');
  }

  app.addContentTypeParser(/^image\/(jpeg|png|webp)$/, { parseAs: 'buffer', bodyLimit: maximumImageBytes }, (_request, body, done) => done(null, body));

  app.get<{ Params: { fileName: string } }>('/product-media/:fileName', {
    schema: { params: { type: 'object', required: ['fileName'], properties: { fileName: { type: 'string', pattern: '^[a-f0-9-]{36}\\.(jpg|png|webp)$' } } } },
  }, async (request, reply) => {
    const { fileName } = request.params;
    if (!/^[a-f0-9-]{36}\.(jpg|png|webp)$/.test(fileName)) return reply.code(404).send();
    const mimeType = extensions.get(extname(fileName));
    if (!mimeType) return reply.code(404).send();
    try {
      const image = await readFile(join(storageDirectory, fileName));
      if (image.byteLength > maximumImageBytes || getMimeType(image) !== mimeType) return reply.code(404).send();
      return reply.header('Cache-Control', 'public, max-age=31536000, immutable').header('X-Content-Type-Options', 'nosniff').type(mimeType).send(image);
    } catch {
      return reply.code(404).send();
    }
  });

  app.post('/admin/agent/product-media', {
    bodyLimit: maximumImageBytes,
    preHandler: async (request, reply) => {
      const token = authorized(request.headers.authorization);
      if (!token || !await auth.authenticate(token)) return reply.code(401).send({ message: 'An administrator session is required' });
    },
  }, async (request, reply) => {
    if (!Buffer.isBuffer(request.body) || request.body.byteLength === 0 || request.body.byteLength > maximumImageBytes) {
      return reply.code(400).send({ message: 'La imagen debe pesar hasta 5 MB.' });
    }
    const mimeType = getMimeType(request.body);
    if (!mimeType) return reply.code(415).send({ message: 'Usa una imagen JPG, PNG o WebP válida.' });
    const fileName = `${randomUUID()}${mimeTypes.get(mimeType)!.extension}`;
    await mkdir(storageDirectory, { recursive: true });
    await writeFile(join(storageDirectory, fileName), request.body, { flag: 'wx', mode: 0o644 });
    return reply.code(201).send({ url: `${baseUrl}/product-media/${fileName}` });
  });
};
