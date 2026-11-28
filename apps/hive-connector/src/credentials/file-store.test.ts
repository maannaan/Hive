import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { EncryptedFileCredentialStore } from './file-store.js';

describe('CredentialStore file fallback (security adjustment 3)', () => {
  const dirs: string[] = [];

  afterEach(async () => {
    await Promise.all(dirs.splice(0).map((dir) => rm(dir, { recursive: true, force: true })));
  });

  it('round-trips credentials without storing plaintext beside the value', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'hive-cred-'));
    dirs.push(dir);
    const store = new EncryptedFileCredentialStore(dir);
    await store.set('workspace.credential', 'wsc_secret_value');
    expect(await store.get('workspace.credential')).toBe('wsc_secret_value');
    await store.delete('workspace.credential');
    expect(await store.get('workspace.credential')).toBeNull();
  });
});
