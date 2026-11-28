/**
 * CredentialStore abstraction for workspace connector credentials.
 *
 * Preferred: OS secure store adapter (optional; not a hard dependency).
 * Fallback: EncryptedFileCredentialStore under ~/.hive/connector/
 *
 * File fallback threat model:
 * - Protects against casual disclosure in logs/screenshots and accidental
 *   commits of plaintext tokens.
 * - Does NOT protect against an attacker with filesystem access to the same
 *   user profile who can also read the key material.
 * - CI uses ephemeral temp dirs. Never claim parity with OS keychain.
 */

export interface CredentialStore {
  get(key: string): Promise<string | null>;
  set(key: string, value: string): Promise<void>;
  delete(key: string): Promise<void>;
}

export const WORKSPACE_CREDENTIAL_KEY = 'workspace.credential';
export const WORKSPACE_ID_KEY = 'workspace.id';
export const WORKSPACE_ROOT_KEY = 'workspace.root';
