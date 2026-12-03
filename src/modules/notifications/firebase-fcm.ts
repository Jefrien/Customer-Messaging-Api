import { createSign } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import type { PushDeviceDirectory } from './push-device-directory.ts';

interface ServiceAccount {
  project_id: string;
  client_email: string;
  private_key: string;
  token_uri?: string;
}

interface DeviceNotification {
  token: string;
  tokenHash: string;
  title: string;
  body: string;
  conversationId: string;
  wamid: string;
}

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function base64Url(value: string) {
  return Buffer.from(value).toString('base64url');
}

function serviceAccount(value: unknown): ServiceAccount {
  if (!isObject(value) || typeof value.project_id !== 'string' || typeof value.client_email !== 'string' ||
      typeof value.private_key !== 'string') {
    throw new Error('Firebase service account file is invalid');
  }
  return {
    project_id: value.project_id,
    client_email: value.client_email,
    private_key: value.private_key,
    token_uri: typeof value.token_uri === 'string' ? value.token_uri : undefined,
  };
}

export async function createFirebaseFcmSender(serviceAccountPath: string, devices: PushDeviceDirectory, request: typeof fetch = fetch) {
  const account = serviceAccount(JSON.parse(await readFile(serviceAccountPath, 'utf8')) as unknown);
  const tokenUri = account.token_uri || 'https://oauth2.googleapis.com/token';
  if (tokenUri !== 'https://oauth2.googleapis.com/token') {
    throw new Error('Firebase service account token_uri must be https://oauth2.googleapis.com/token');
  }
  let cachedAccessToken: { value: string; expiresAt: number } | undefined;

  async function accessToken(forceRefresh = false) {
    if (!forceRefresh && cachedAccessToken && cachedAccessToken.expiresAt > Date.now() + 60_000) {
      return cachedAccessToken.value;
    }

    const now = Math.floor(Date.now() / 1_000);
    const unsigned = `${base64Url(JSON.stringify({ alg: 'RS256', typ: 'JWT' }))}.${base64Url(JSON.stringify({
      iss: account.client_email,
      scope: 'https://www.googleapis.com/auth/firebase.messaging',
      aud: tokenUri,
      iat: now,
      exp: now + 3_600,
    }))}`;
    const assertion = `${unsigned}.${createSign('RSA-SHA256').update(unsigned).sign(account.private_key, 'base64url')}`;
    const response = await request(tokenUri, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer',
        assertion,
      }),
      redirect: 'error',
      signal: AbortSignal.timeout(15_000),
    });
    const result: unknown = await response.json().catch(() => undefined);
    if (!response.ok || !isObject(result) || typeof result.access_token !== 'string') {
      throw new Error(`Firebase OAuth token request failed (${response.status})`);
    }
    const expiresIn = typeof result.expires_in === 'number' ? result.expires_in : 3_600;
    cachedAccessToken = { value: result.access_token, expiresAt: Date.now() + expiresIn * 1_000 };
    return cachedAccessToken.value;
  }

  async function sendOne(notification: DeviceNotification) {
    for (let attempt = 0; attempt < 2; attempt += 1) {
      const bearer = await accessToken(attempt > 0);
      const response = await request(`https://fcm.googleapis.com/v1/projects/${encodeURIComponent(account.project_id)}/messages:send`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${bearer}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({
          message: {
            token: notification.token,
            notification: { title: notification.title, body: notification.body },
            data: { conversationId: notification.conversationId, wamid: notification.wamid },
            android: { priority: 'high' },
          },
        }),
        redirect: 'error',
        signal: AbortSignal.timeout(15_000),
      });
      if (response.ok) return 'sent' as const;
      const result: unknown = await response.json().catch(() => undefined);
      const details = isObject(result) && isObject(result.error) && Array.isArray(result.error.details)
        ? result.error.details
        : [];
      const errorCodes = details.flatMap((detail) => isObject(detail) && typeof detail.errorCode === 'string' ? [detail.errorCode] : []);
      if (errorCodes.includes('UNREGISTERED')) return 'invalid' as const;
      if (response.status === 401 && attempt === 0) continue;
      throw new Error(`Firebase notification request failed (${response.status})`);
    }
    throw new Error('Firebase notification request failed after refreshing authorization');
  }

  return async (notification: Omit<DeviceNotification, 'token' | 'tokenHash'>) => {
    const registered = await devices.all();
    const invalidTokens: string[] = [];
    for (let offset = 0; offset < registered.length; offset += 20) {
      const results = await Promise.all(registered.slice(offset, offset + 20).map(async (device) => ({
        device,
        result: await sendOne({ ...notification, ...device }),
      })));
      invalidTokens.push(...results.filter(({ result }) => result === 'invalid').map(({ device }) => device.tokenHash));
    }
    await devices.removeInvalidTokens(invalidTokens);
    return registered.length;
  };
}
