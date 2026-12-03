import { createHash, randomUUID } from 'node:crypto';
import { mkdir, readFile, rename, unlink, writeFile } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { ConversationIdentity } from '../conversations/conversation-reader.ts';

export type WhatsAppMediaType = 'image' | 'audio';
export interface StoredMedia {
  bytes: Buffer;
  mimeType: string;
}

interface MediaMetadata {
  url?: unknown;
  mime_type?: unknown;
  file_size?: unknown;
}

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function supportedMimeType(type: WhatsAppMediaType, mimeType: string): boolean {
  const base = mimeType.split(';', 1)[0].trim().toLowerCase();
  if (type === 'image') return ['image/jpeg', 'image/png', 'image/webp'].includes(base);
  return ['audio/aac', 'audio/amr', 'audio/mpeg', 'audio/mp4', 'audio/ogg'].includes(base);
}

function allowedMediaUrl(value: unknown): value is string {
  if (typeof value !== 'string') return false;
  try {
    const url = new URL(value);
    return url.protocol === 'https:' && (
      url.hostname === 'graph.facebook.com' ||
      url.hostname.endsWith('.fbsbx.com') ||
      url.hostname.endsWith('.fbcdn.net')
    );
  } catch {
    return false;
  }
}

async function readBounded(response: Response, maximumBytes: number): Promise<Buffer | undefined> {
  if (!response.body) return;
  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      total += value.byteLength;
      if (total > maximumBytes) {
        await reader.cancel();
        return;
      }
      chunks.push(value);
    }
  } finally {
    reader.releaseLock();
  }
  return Buffer.concat(chunks, total);
}

export function createWhatsAppMediaLibrary(
  accessToken: string,
  directory?: string,
  request: typeof fetch = fetch,
) {
  const defaultDirectory = join(dirname(fileURLToPath(import.meta.url)), '..', '..', '..', 'storage', 'media');
  const storageDirectory = resolve(directory || process.env.WHATSAPP_MEDIA_DIR || defaultDirectory);

  return {
    async get(identity: ConversationIdentity, mediaId: string, type: WhatsAppMediaType): Promise<StoredMedia | undefined> {
      if (!/^[A-Za-z0-9_-]{1,256}$/.test(mediaId)) return;
      const fileKey = createHash('sha256')
        .update(JSON.stringify([identity.accountId, identity.phoneNumberId, mediaId]))
        .digest('hex');
      const mediaPath = join(storageDirectory, `${fileKey}.media`);
      const metadataPath = join(storageDirectory, `${fileKey}.json`);
      const maximumBytes = type === 'image' ? 5 * 1024 * 1024 : 16 * 1024 * 1024;

      try {
        const [bytes, metadataContent] = await Promise.all([readFile(mediaPath), readFile(metadataPath, 'utf8')]);
        const metadata: unknown = JSON.parse(metadataContent);
        if (isObject(metadata) && typeof metadata.mimeType === 'string' &&
            bytes.byteLength <= maximumBytes && supportedMimeType(type, metadata.mimeType)) {
          return { bytes, mimeType: metadata.mimeType };
        }
      } catch {
        // Missing or incomplete cache entries are downloaded again from Meta.
      }

      if (!/^\d+$/.test(identity.phoneNumberId)) return;
      const metadataUrl = new URL(`https://graph.facebook.com/v27.0/${encodeURIComponent(mediaId)}`);
      metadataUrl.searchParams.set('phone_number_id', identity.phoneNumberId);
      try {
        const metadataResponse = await request(metadataUrl, {
          headers: { Authorization: `Bearer ${accessToken}` },
          redirect: 'error',
          signal: AbortSignal.timeout(15_000),
        });
        if (!metadataResponse.ok) return;
        const metadata: unknown = await metadataResponse.json();
        if (!isObject(metadata) || !allowedMediaUrl(metadata.url) || typeof metadata.mime_type !== 'string' ||
            !supportedMimeType(type, metadata.mime_type) ||
            (typeof metadata.file_size === 'number' && metadata.file_size > maximumBytes)) return;

        const contentResponse = await request(metadata.url, {
          headers: { Authorization: `Bearer ${accessToken}` },
          redirect: 'error',
          signal: AbortSignal.timeout(45_000),
        });
        if (!contentResponse.ok) return;
        const responseMimeType = (contentResponse.headers.get('Content-Type') || '').split(';', 1)[0].trim().toLowerCase();
        if (!supportedMimeType(type, responseMimeType) ||
            responseMimeType !== metadata.mime_type.split(';', 1)[0].trim().toLowerCase()) return;
        const bytes = await readBounded(contentResponse, maximumBytes);
        if (!bytes) return;

        await mkdir(storageDirectory, { recursive: true, mode: 0o700 });
        const suffix = randomUUID();
        const temporaryMediaPath = join(storageDirectory, `.${fileKey}.${suffix}.tmp`);
        const temporaryMetadataPath = join(storageDirectory, `.${fileKey}.${suffix}.json.tmp`);
        const mimeType = responseMimeType;
        try {
          await writeFile(temporaryMediaPath, bytes, { mode: 0o600, flag: 'wx' });
          await writeFile(temporaryMetadataPath, JSON.stringify({ mimeType }), { mode: 0o600, flag: 'wx' });
          await rename(temporaryMediaPath, mediaPath);
          await rename(temporaryMetadataPath, metadataPath);
        } finally {
          await Promise.all([
            unlink(temporaryMediaPath).catch(() => undefined),
            unlink(temporaryMetadataPath).catch(() => undefined),
          ]);
        }
        return { bytes, mimeType };
      } catch {
        return;
      }
    },
  };
}

export type WhatsAppMediaLibrary = ReturnType<typeof createWhatsAppMediaLibrary>;
