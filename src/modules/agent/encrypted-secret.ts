import { createCipheriv, createDecipheriv, randomBytes } from 'node:crypto';

const algorithm = 'aes-256-gcm';

function encryptionKey(value: string | undefined) {
  if (!value || !/^[a-fA-F0-9]{64}$/.test(value)) {
    throw new Error('AGENT_SECRETS_ENCRYPTION_KEY must contain 64 hexadecimal characters');
  }
  return Buffer.from(value, 'hex');
}

export function encryptSecret(plaintext: string, keyValue: string | undefined) {
  const iv = randomBytes(12);
  const cipher = createCipheriv(algorithm, encryptionKey(keyValue), iv);
  const encrypted = Buffer.concat([cipher.update(plaintext, 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();
  return `v1:${iv.toString('base64')}:${tag.toString('base64')}:${encrypted.toString('base64')}`;
}

export function decryptSecret(envelope: string, keyValue: string | undefined) {
  const [version, encodedIv, encodedTag, encodedCiphertext, extra] = envelope.split(':');
  if (version !== 'v1' || !encodedIv || !encodedTag || !encodedCiphertext || extra !== undefined) {
    throw new Error('Stored agent secret has an unsupported format');
  }
  const decipher = createDecipheriv(algorithm, encryptionKey(keyValue), Buffer.from(encodedIv, 'base64'));
  decipher.setAuthTag(Buffer.from(encodedTag, 'base64'));
  return Buffer.concat([
    decipher.update(Buffer.from(encodedCiphertext, 'base64')),
    decipher.final(),
  ]).toString('utf8');
}
