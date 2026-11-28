import { loadConnectorConfig } from '@hive/config';
import { createCredentialStore, EncryptedFileCredentialStore } from './credentials/file-store.js';
import {
  WORKSPACE_CREDENTIAL_KEY,
  WORKSPACE_ID_KEY,
  WORKSPACE_ROOT_KEY,
  type CredentialStore,
} from './credentials/store.js';

export const CONNECTOR_VERSION = '0.2.1';

export type ConnectorRuntime = {
  apiUrl: string;
  store: CredentialStore;
  homeDir: string;
};

export function createRuntime(env: NodeJS.ProcessEnv = process.env): ConnectorRuntime {
  const config = loadConnectorConfig(env);
  const homeDir = EncryptedFileCredentialStore.defaultHome(config.HIVE_CONNECTOR_HOME);
  return {
    apiUrl: config.HIVE_API_URL.replace(/\/$/, ''),
    store: createCredentialStore(homeDir),
    homeDir,
  };
}

export async function requireSession(store: CredentialStore): Promise<{
  credential: string;
  workspaceId: string;
  root: string | null;
}> {
  const credential = await store.get(WORKSPACE_CREDENTIAL_KEY);
  const workspaceId = await store.get(WORKSPACE_ID_KEY);
  if (!credential || !workspaceId) {
    throw new Error('Not enrolled. Run: hive-connector enroll <code>');
  }
  const root = await store.get(WORKSPACE_ROOT_KEY);
  return { credential, workspaceId, root };
}

export { WORKSPACE_CREDENTIAL_KEY, WORKSPACE_ID_KEY, WORKSPACE_ROOT_KEY };
