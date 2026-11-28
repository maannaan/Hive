import { createHash, randomBytes, scrypt as scryptCallback, timingSafeEqual } from 'node:crypto';
import { promisify } from 'node:util';

const scrypt = promisify(scryptCallback);

export function hashOpaqueSecret(value: string): string {
  return createHash('sha256').update(value).digest('hex');
}

export function safeEqualHex(a: string, b: string): boolean {
  const left = Buffer.from(a);
  const right = Buffer.from(b);
  if (left.length !== right.length) {
    return false;
  }
  return timingSafeEqual(left, right);
}

export async function hashPassword(password: string): Promise<string> {
  const salt = randomBytes(16).toString('hex');
  const derived = (await scrypt(password, salt, 64)) as Buffer;
  return `scrypt$${salt}$${derived.toString('hex')}`;
}

export async function verifyPassword(password: string, stored: string): Promise<boolean> {
  const [algo, salt, hash] = stored.split('$');
  if (algo !== 'scrypt' || !salt || !hash) {
    return false;
  }
  const derived = (await scrypt(password, salt, 64)) as Buffer;
  const left = Buffer.from(hash, 'hex');
  const right = derived;
  if (left.length !== right.length) {
    return false;
  }
  return timingSafeEqual(left, right);
}

export function generateUserToken(): string {
  return `ht_${randomBytes(32).toString('base64url')}`;
}

export function generateEnrollmentCode(): string {
  return `enr_${randomBytes(24).toString('base64url')}`;
}

export function generateWorkspaceCredential(): string {
  return `ws_${randomBytes(32).toString('base64url')}`;
}

export function hashMatches(plaintext: string, expectedHash: string): boolean {
  return safeEqualHex(hashOpaqueSecret(plaintext), expectedHash);
}
