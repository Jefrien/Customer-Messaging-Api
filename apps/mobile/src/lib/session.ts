import { SecureStorage } from '@aparajita/capacitor-secure-storage';
import { Capacitor } from '@capacitor/core';

const sessionKey = 'staff-session';
let browserSession: string | null = null;

export async function readSession(): Promise<string | null> {
  if (Capacitor.isNativePlatform()) {
    const value = await SecureStorage.get(sessionKey);
    return typeof value === 'string' ? value : null;
  }
  return browserSession;
}

export async function writeSession(token: string): Promise<void> {
  if (Capacitor.isNativePlatform()) await SecureStorage.set(sessionKey, token);
  else browserSession = token;
}

export async function clearSession(): Promise<void> {
  if (Capacitor.isNativePlatform()) await SecureStorage.remove(sessionKey);
  else browserSession = null;
}
