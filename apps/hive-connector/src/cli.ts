#!/usr/bin/env node
import { createLogger } from '@hive/observability';
import * as api from './api-client.js';
import { parseDeletionArgs } from './delete-args.js';
import { scanWorkspace } from './scan/scanner.js';
import { resolveWorkspaceRoot } from './scan/paths.js';
import {
  CONNECTOR_VERSION,
  createRuntime,
  requireSession,
  WORKSPACE_CREDENTIAL_KEY,
  WORKSPACE_ID_KEY,
  WORKSPACE_ROOT_KEY,
} from './state.js';

const logger = createLogger({ service: 'hive-connector' });

async function main(argv: string[]): Promise<void> {
  const [command, ...rest] = argv;
  const runtime = createRuntime();

  switch (command) {
    case 'enroll': {
      const code = rest[0];
      if (!code) {
        throw new Error('Usage: hive-connector enroll <enrollmentCode>');
      }
      const result = await api.enroll(runtime.apiUrl, code);
      await runtime.store.set(WORKSPACE_CREDENTIAL_KEY, result.credential);
      await runtime.store.set(WORKSPACE_ID_KEY, result.workspace.id);
      // Never print the credential.
      console.log(`Enrolled workspace ${result.workspace.id} (credential stored securely).`);
      console.log(`Storage: ${runtime.homeDir} (see CredentialStore threat model).`);
      break;
    }
    case 'connect': {
      const rootFlag = rest.indexOf('--root');
      const rootArg = rootFlag >= 0 ? rest[rootFlag + 1] : rest[0];
      if (!rootArg) {
        throw new Error('Usage: hive-connector connect --root <path>');
      }
      const session = await requireSession(runtime.store);
      const root = await resolveWorkspaceRoot(rootArg);
      await runtime.store.set(WORKSPACE_ROOT_KEY, root);
      await api.heartbeat(runtime.apiUrl, session.credential, session.workspaceId);
      console.log(`Connected root ${root} to workspace ${session.workspaceId}`);
      break;
    }
    case 'preview': {
      const session = await requireSession(runtime.store);
      if (!session.root) {
        throw new Error('No connected root. Run: hive-connector connect --root <path>');
      }
      const scan = await scanWorkspace(session.root);
      const preview = await api.previewContext(
        runtime.apiUrl,
        session.credential,
        session.workspaceId,
        {
          localRootName: scan.localRootName,
          connectorVersion: CONNECTOR_VERSION,
          items: scan.items,
          scanComplete: true as const,
        },
      );
      console.log(
        JSON.stringify(
          {
            syncRunId: preview.syncRunId,
            manifestHash: preview.manifestHash,
            acceptedCount: preview.acceptedCount,
            rejected: preview.rejected,
            excludedLocal: scan.excluded.map((item) => ({
              relativePath: item.relativePath,
              reason: item.reason,
            })),
            gitSkippedReason: scan.gitSkippedReason ?? null,
            expiresAt: preview.expiresAt,
          },
          null,
          2,
        ),
      );
      break;
    }
    case 'sync': {
      const session = await requireSession(runtime.store);
      if (!session.root) {
        throw new Error('No connected root. Run: hive-connector connect --root <path>');
      }
      const deletionFlag = rest.indexOf('--delete');
      const deletionPaths =
        deletionFlag >= 0
          ? rest.slice(deletionFlag + 1).filter((value) => !value.startsWith('--'))
          : [];

      const scan = await scanWorkspace(session.root);
      const preview = await api.previewContext(
        runtime.apiUrl,
        session.credential,
        session.workspaceId,
        {
          localRootName: scan.localRootName,
          connectorVersion: CONNECTOR_VERSION,
          items: scan.items,
          scanComplete: true as const,
        },
      );
      console.log(
        `Preview ready: ${preview.acceptedCount} items. Approve to continue? (explicit CLI approval)`,
      );
      // Explicit approval step: require --approve flag to proceed (no silent sync).
      if (!rest.includes('--approve')) {
        console.log('Re-run with --approve to bind approval and sync this exact preview.');
        console.log(`syncRunId=${preview.syncRunId}`);
        console.log(`manifestHash=${preview.manifestHash}`);
        break;
      }
      const approval = await api.approveContext(
        runtime.apiUrl,
        session.credential,
        session.workspaceId,
        {
          syncRunId: preview.syncRunId,
          manifestHash: preview.manifestHash,
        },
      );
      const deletionManifest = parseDeletionArgs(deletionPaths);
      const sync = await api.syncContext(runtime.apiUrl, session.credential, session.workspaceId, {
        syncRunId: preview.syncRunId,
        approvalId: approval.approvalId,
        approvalToken: approval.approvalToken,
        manifestHash: preview.manifestHash,
        scanComplete: true as const,
        items: scan.items,
        deletionManifest,
        localRootName: scan.localRootName,
        connectorVersion: CONNECTOR_VERSION,
      });
      console.log(
        JSON.stringify(
          {
            syncRunId: sync.syncRunId,
            upserted: sync.upserted,
            deleted: sync.deleted,
            status: sync.status,
            excludedLocal: scan.excluded.map((item) => ({
              relativePath: item.relativePath,
              reason: item.reason,
            })),
          },
          null,
          2,
        ),
      );
      break;
    }
    case 'status': {
      const session = await requireSession(runtime.store);
      console.log(
        JSON.stringify(
          {
            workspaceId: session.workspaceId,
            root: session.root,
            connectorVersion: CONNECTOR_VERSION,
            credentialStored: true,
          },
          null,
          2,
        ),
      );
      break;
    }
    case 'disconnect': {
      const session = await requireSession(runtime.store);
      await api.disconnect(runtime.apiUrl, session.credential, session.workspaceId);
      await runtime.store.delete(WORKSPACE_CREDENTIAL_KEY);
      await runtime.store.delete(WORKSPACE_ID_KEY);
      await runtime.store.delete(WORKSPACE_ROOT_KEY);
      console.log(`Disconnected workspace ${session.workspaceId}`);
      break;
    }
    case 'help':
    case undefined:
      console.log(`hive-connector ${CONNECTOR_VERSION}
Commands:
  enroll <code>
  connect --root <path>
  preview
  sync [--approve] [--delete <itemType:path|path> ...]
  status
  disconnect

Deletion examples:
  --delete document:README.md
  --delete config:package.json
  --delete git_status:`);
      break;
    default:
      throw new Error(`Unknown command: ${command}`);
  }
}

main(process.argv.slice(2)).catch((error: unknown) => {
  const message = error instanceof Error ? error.message : 'Connector failed';
  logger.error({ err: error }, message);
  console.error(message);
  process.exitCode = 1;
});
