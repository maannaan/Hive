import { createCipheriv, createDecipheriv, createHash, randomBytes } from 'node:crypto';
import { mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { homedir } from 'node:os';
import type { CredentialStore } from './store.js';

const ALGORITHM = 'aes-256-gcm';

/**
 * Encrypted file credential store. Key material is derived from a local
 * machine salt stored beside ciphertext — see store.ts threat model.
 * Never log or print credential values.
 */
export class EncryptedFileCredentialStore implements CredentialStore {
  constructor(private readonly baseDir: string) {}

  static defaultHome(override?: string): string {
    return override ?? join(homedir(), '.hive', 'connector');
  }

  private keyPath(key: string): string {
    const safe = createHash('sha256').update(key).digest('hex').slice(0, 32);
    return join(this.baseDir, 'secrets', `${safe}.enc`);
  }

  private async ensureKeyMaterial(): Promise<Buffer> {
    const materialPath = join(this.baseDir, 'key-material.bin');
    await mkdir(dirname(materialPath), { recursive: true });
    try {
      return await readFile(materialPath);
    } catch {
      const material = randomBytes(32);
      await writeFile(materialPath, material, { mode: 0o600 });
      return material;
    }
  }

  private async deriveKey(): Promise<Buffer> {
    const material = await this.ensureKeyMaterial();
    return createHash('sha256').update(material).update('hive-connector-v1').digest();
  }

  async get(key: string): Promise<string | null> {
    const path = this.keyPath(key);
    try {
      const raw = await readFile(path);
      const iv = raw.subarray(0, 12);
      const tag = raw.subarray(12, 28);
      const data = raw.subarray(28);
      const decipher = createDecipheriv(ALGORITHM, await this.deriveKey(), iv);
      decipher.setAuthTag(tag);
      const plain = Buffer.concat([decipher.update(data), decipher.final()]);
      return plain.toString('utf8');
    } catch {
      return null;
    }
  }

  async set(key: string, value: string): Promise<void> {
    const path = this.keyPath(key);
    await mkdir(dirname(path), { recursive: true });
    const iv = randomBytes(12);
    const cipher = createCipheriv(ALGORITHM, await this.deriveKey(), iv);
    const encrypted = Buffer.concat([cipher.update(value, 'utf8'), cipher.final()]);
    const tag = cipher.getAuthTag();
    await writeFile(path, Buffer.concat([iv, tag, encrypted]), { mode: 0o600 });
  }

  async delete(key: string): Promise<void> {
    const path = this.keyPath(key);
    await rm(path, { force: true });
  }
}

export function createCredentialStore(homeDir?: string): CredentialStore {
  return new EncryptedFileCredentialStore(EncryptedFileCredentialStore.defaultHome(homeDir));
}
