import { afterAll, describe, expect, it } from 'vitest';
import { eq } from 'drizzle-orm';
import { loadApiConfig } from '@hive/config';
import { workspaceContextItems } from '@hive/database';
import { buildApp } from './app.js';

const runIntegration = process.env.HIVE_INTEGRATION === '1';

function authHeaders(token: string) {
  return { authorization: `Bearer ${token}` };
}

describe.runIf(runIntegration)('context capture security adjustments', () => {
  const setup = async () => {
    const config = loadApiConfig();
    return buildApp({ config });
  };

  let appPromise: ReturnType<typeof setup> | undefined;

  afterAll(async () => {
    if (!appPromise) return;
    const app = await appPromise;
    await app.close();
  });

  it('enforces approval binding, deletion manifest, permissions, and revoke semantics', async () => {
    appPromise = setup();
    const app = await appPromise;
    const suffix = Date.now();

    const register = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/register',
      payload: {
        email: `ctx-${suffix}@example.com`,
        displayName: 'Ctx User',
        password: 'password-ctx-123',
      },
    });
    expect(register.statusCode).toBe(201);
    const user = register.json() as { token: string };

    const org = await app.inject({
      method: 'POST',
      url: '/api/v1/organizations',
      headers: authHeaders(user.token),
      payload: { name: `Ctx Org ${suffix}` },
    });
    const organizationId = (org.json() as { organization: { id: string } }).organization.id;

    const project = await app.inject({
      method: 'POST',
      url: `/api/v1/organizations/${organizationId}/projects`,
      headers: authHeaders(user.token),
      payload: { name: `Ctx Project ${suffix}` },
    });
    const projectId = (project.json() as { project: { id: string } }).project.id;

    const workspaceCreate = await app.inject({
      method: 'POST',
      url: `/api/v1/projects/${projectId}/workspaces`,
      headers: authHeaders(user.token),
      payload: { name: `Ctx WS ${suffix}` },
    });
    const created = workspaceCreate.json() as {
      workspace: { id: string };
      enrollmentCode: string;
    };

    const enroll = await app.inject({
      method: 'POST',
      url: '/api/v1/workspaces/enroll',
      payload: { enrollmentCode: created.enrollmentCode },
    });
    const enrolled = enroll.json() as { credential: string };
    const workspaceId = created.workspace.id;
    const wsAuth = authHeaders(enrolled.credential);

    // Without allowInboundSync, preview is forbidden.
    const blockedInbound = await app.inject({
      method: 'POST',
      url: `/api/v1/workspaces/${workspaceId}/context/preview`,
      headers: wsAuth,
      payload: {
        localRootName: 'demo',
        connectorVersion: '0.2.0',
        scanComplete: true,
        items: [
          {
            itemType: 'document',
            relativePath: 'README.md',
            contentHash: 'abc1234567890abc',
            contentText: '# hi',
          },
        ],
      },
    });
    expect(blockedInbound.statusCode).toBe(403);

    await app.inject({
      method: 'PATCH',
      url: `/api/v1/workspaces/${workspaceId}/permissions`,
      headers: authHeaders(user.token),
      payload: {
        permissions: {
          allowInboundSync: true,
          shareContext: true,
          shareFiles: false,
        },
      },
    });

    // With sync+context but without shareFiles, documents are rejected (not accepted).
    const deniedPreview = await app.inject({
      method: 'POST',
      url: `/api/v1/workspaces/${workspaceId}/context/preview`,
      headers: wsAuth,
      payload: {
        localRootName: 'demo',
        connectorVersion: '0.2.0',
        scanComplete: true,
        items: [
          {
            itemType: 'document',
            relativePath: 'README.md',
            contentHash: 'abc1234567890abc',
            contentText: '# hi',
          },
        ],
      },
    });
    expect(deniedPreview.statusCode).toBe(200);
    const deniedBody = deniedPreview.json() as { acceptedCount: number; rejected: unknown[] };
    expect(deniedBody.acceptedCount).toBe(0);
    expect(deniedBody.rejected.length).toBe(1);

    await app.inject({
      method: 'PATCH',
      url: `/api/v1/workspaces/${workspaceId}/permissions`,
      headers: authHeaders(user.token),
      payload: {
        permissions: {
          allowInboundSync: true,
          shareContext: true,
          shareFiles: true,
        },
      },
    });

    const itemA = {
      itemType: 'document' as const,
      relativePath: 'a.md',
      contentHash: 'hash-a-000000000001',
      contentText: 'alpha',
      byteSize: 5,
    };
    const itemB = {
      itemType: 'document' as const,
      relativePath: 'b.md',
      contentHash: 'hash-b-000000000001',
      contentText: 'bravo',
      byteSize: 5,
    };

    const preview1 = await app.inject({
      method: 'POST',
      url: `/api/v1/workspaces/${workspaceId}/context/preview`,
      headers: wsAuth,
      payload: {
        localRootName: 'demo',
        connectorVersion: '0.2.0',
        scanComplete: true,
        items: [itemA, itemB],
      },
    });
    expect(preview1.statusCode).toBe(200);
    const previewBody = preview1.json() as {
      syncRunId: string;
      manifestHash: string;
      acceptedCount: number;
    };
    expect(previewBody.acceptedCount).toBe(2);

    const approve1 = await app.inject({
      method: 'POST',
      url: `/api/v1/workspaces/${workspaceId}/context/approvals`,
      headers: wsAuth,
      payload: {
        syncRunId: previewBody.syncRunId,
        manifestHash: previewBody.manifestHash,
      },
    });
    expect(approve1.statusCode).toBe(200);
    const approval = approve1.json() as { approvalId: string; approvalToken: string };

    // Adjustment 2: changed content hash after approval must fail.
    const tamperedSync = await app.inject({
      method: 'POST',
      url: `/api/v1/workspaces/${workspaceId}/context/sync`,
      headers: wsAuth,
      payload: {
        syncRunId: previewBody.syncRunId,
        approvalId: approval.approvalId,
        approvalToken: approval.approvalToken,
        manifestHash: previewBody.manifestHash,
        scanComplete: true,
        localRootName: 'demo',
        connectorVersion: '0.2.0',
        items: [{ ...itemA, contentHash: 'tampered-hash-00001' }, itemB],
        deletionManifest: [],
      },
    });
    expect(tamperedSync.statusCode).toBe(409);

    // M2.1: approval is consumed even on failed post-auth validation — no replay.
    const replay = await app.inject({
      method: 'POST',
      url: `/api/v1/workspaces/${workspaceId}/context/sync`,
      headers: wsAuth,
      payload: {
        syncRunId: previewBody.syncRunId,
        approvalId: approval.approvalId,
        approvalToken: approval.approvalToken,
        manifestHash: previewBody.manifestHash,
        scanComplete: true,
        localRootName: 'demo',
        connectorVersion: '0.2.0',
        items: [itemA, itemB],
        deletionManifest: [],
      },
    });
    expect(replay.statusCode).toBe(409);

    // Fresh preview+approval for successful sync.
    const preview2 = await app.inject({
      method: 'POST',
      url: `/api/v1/workspaces/${workspaceId}/context/preview`,
      headers: wsAuth,
      payload: {
        localRootName: 'demo',
        connectorVersion: '0.2.0',
        scanComplete: true,
        items: [itemA, itemB],
      },
    });
    const preview2Body = preview2.json() as { syncRunId: string; manifestHash: string };
    const approve2 = await app.inject({
      method: 'POST',
      url: `/api/v1/workspaces/${workspaceId}/context/approvals`,
      headers: wsAuth,
      payload: {
        syncRunId: preview2Body.syncRunId,
        manifestHash: preview2Body.manifestHash,
      },
    });
    const approval2 = approve2.json() as { approvalId: string; approvalToken: string };

    const syncOk = await app.inject({
      method: 'POST',
      url: `/api/v1/workspaces/${workspaceId}/context/sync`,
      headers: wsAuth,
      payload: {
        syncRunId: preview2Body.syncRunId,
        approvalId: approval2.approvalId,
        approvalToken: approval2.approvalToken,
        manifestHash: preview2Body.manifestHash,
        scanComplete: true,
        localRootName: 'demo',
        connectorVersion: '0.2.0',
        items: [itemA, itemB],
        deletionManifest: [],
      },
    });
    expect(syncOk.statusCode).toBe(200);
    expect((syncOk.json() as { upserted: number }).upserted).toBe(2);

    // Adjustment 1: unknown deletion key rejected; no mass delete without manifest.
    const preview3 = await app.inject({
      method: 'POST',
      url: `/api/v1/workspaces/${workspaceId}/context/preview`,
      headers: wsAuth,
      payload: {
        localRootName: 'demo',
        connectorVersion: '0.2.0',
        scanComplete: true,
        items: [itemA],
      },
    });
    const preview3Body = preview3.json() as { syncRunId: string; manifestHash: string };
    const approve3 = await app.inject({
      method: 'POST',
      url: `/api/v1/workspaces/${workspaceId}/context/approvals`,
      headers: wsAuth,
      payload: {
        syncRunId: preview3Body.syncRunId,
        manifestHash: preview3Body.manifestHash,
      },
    });
    const approval3 = approve3.json() as { approvalId: string; approvalToken: string };

    const badDelete = await app.inject({
      method: 'POST',
      url: `/api/v1/workspaces/${workspaceId}/context/sync`,
      headers: wsAuth,
      payload: {
        syncRunId: preview3Body.syncRunId,
        approvalId: approval3.approvalId,
        approvalToken: approval3.approvalToken,
        manifestHash: preview3Body.manifestHash,
        scanComplete: true,
        localRootName: 'demo',
        connectorVersion: '0.2.0',
        items: [itemA],
        deletionManifest: [{ itemType: 'document', relativePath: 'never-existed.md' }],
      },
    });
    expect(badDelete.statusCode).toBe(400);

    // Explicit deletion of known active item b.md
    const preview4 = await app.inject({
      method: 'POST',
      url: `/api/v1/workspaces/${workspaceId}/context/preview`,
      headers: wsAuth,
      payload: {
        localRootName: 'demo',
        connectorVersion: '0.2.0',
        scanComplete: true,
        items: [itemA],
      },
    });
    const preview4Body = preview4.json() as { syncRunId: string; manifestHash: string };
    const approve4 = await app.inject({
      method: 'POST',
      url: `/api/v1/workspaces/${workspaceId}/context/approvals`,
      headers: wsAuth,
      payload: {
        syncRunId: preview4Body.syncRunId,
        manifestHash: preview4Body.manifestHash,
      },
    });
    const approval4 = approve4.json() as { approvalId: string; approvalToken: string };

    const deleteSync = await app.inject({
      method: 'POST',
      url: `/api/v1/workspaces/${workspaceId}/context/sync`,
      headers: wsAuth,
      payload: {
        syncRunId: preview4Body.syncRunId,
        approvalId: approval4.approvalId,
        approvalToken: approval4.approvalToken,
        manifestHash: preview4Body.manifestHash,
        scanComplete: true,
        localRootName: 'demo',
        connectorVersion: '0.2.0',
        items: [itemA],
        deletionManifest: [{ itemType: 'document', relativePath: 'b.md' }],
      },
    });
    expect(deleteSync.statusCode).toBe(200);
    expect((deleteSync.json() as { deleted: number }).deleted).toBe(1);

    const list = await app.inject({
      method: 'GET',
      url: `/api/v1/workspaces/${workspaceId}/context`,
      headers: authHeaders(user.token),
    });
    expect(list.statusCode).toBe(200);
    const listed = list.json() as { items: Array<{ relativePath: string | null }> };
    expect(listed.items).toHaveLength(1);
    expect(listed.items[0]?.relativePath).toBe('a.md');

    // Adjustment 5: remove one item
    const itemId = (
      await app.database.db
        .select()
        .from(workspaceContextItems)
        .where(eq(workspaceContextItems.workspaceId, workspaceId))
    ).find((row) => row.status === 'active')!.id;

    const remove = await app.inject({
      method: 'DELETE',
      url: `/api/v1/context/${itemId}`,
      headers: authHeaders(user.token),
    });
    expect(remove.statusCode).toBe(200);

    // Re-sync one item then clear
    const preview5 = await app.inject({
      method: 'POST',
      url: `/api/v1/workspaces/${workspaceId}/context/preview`,
      headers: wsAuth,
      payload: {
        localRootName: 'demo',
        connectorVersion: '0.2.0',
        scanComplete: true,
        items: [itemA],
      },
    });
    const preview5Body = preview5.json() as { syncRunId: string; manifestHash: string };
    const approve5 = await app.inject({
      method: 'POST',
      url: `/api/v1/workspaces/${workspaceId}/context/approvals`,
      headers: wsAuth,
      payload: {
        syncRunId: preview5Body.syncRunId,
        manifestHash: preview5Body.manifestHash,
      },
    });
    const approval5 = approve5.json() as { approvalId: string; approvalToken: string };
    await app.inject({
      method: 'POST',
      url: `/api/v1/workspaces/${workspaceId}/context/sync`,
      headers: wsAuth,
      payload: {
        syncRunId: preview5Body.syncRunId,
        approvalId: approval5.approvalId,
        approvalToken: approval5.approvalToken,
        manifestHash: preview5Body.manifestHash,
        scanComplete: true,
        localRootName: 'demo',
        connectorVersion: '0.2.0',
        items: [itemA],
        deletionManifest: [],
      },
    });

    const clear = await app.inject({
      method: 'DELETE',
      url: `/api/v1/workspaces/${workspaceId}/context`,
      headers: authHeaders(user.token),
    });
    expect(clear.statusCode).toBe(200);

    // Sync again then revoke workspace → context revoked, sync blocked
    const preview6 = await app.inject({
      method: 'POST',
      url: `/api/v1/workspaces/${workspaceId}/context/preview`,
      headers: wsAuth,
      payload: {
        localRootName: 'demo',
        connectorVersion: '0.2.0',
        scanComplete: true,
        items: [itemA],
      },
    });
    const preview6Body = preview6.json() as { syncRunId: string; manifestHash: string };
    const approve6 = await app.inject({
      method: 'POST',
      url: `/api/v1/workspaces/${workspaceId}/context/approvals`,
      headers: wsAuth,
      payload: {
        syncRunId: preview6Body.syncRunId,
        manifestHash: preview6Body.manifestHash,
      },
    });
    const approval6 = approve6.json() as { approvalId: string; approvalToken: string };
    await app.inject({
      method: 'POST',
      url: `/api/v1/workspaces/${workspaceId}/context/sync`,
      headers: wsAuth,
      payload: {
        syncRunId: preview6Body.syncRunId,
        approvalId: approval6.approvalId,
        approvalToken: approval6.approvalToken,
        manifestHash: preview6Body.manifestHash,
        scanComplete: true,
        localRootName: 'demo',
        connectorVersion: '0.2.0',
        items: [itemA],
        deletionManifest: [],
      },
    });

    const revoke = await app.inject({
      method: 'POST',
      url: `/api/v1/workspaces/${workspaceId}/revoke`,
      headers: authHeaders(user.token),
    });
    expect(revoke.statusCode).toBe(200);

    const listAfterRevoke = await app.inject({
      method: 'GET',
      url: `/api/v1/workspaces/${workspaceId}/context`,
      headers: authHeaders(user.token),
    });
    expect((listAfterRevoke.json() as { items: unknown[] }).items).toHaveLength(0);

    const blocked = await app.inject({
      method: 'POST',
      url: `/api/v1/workspaces/${workspaceId}/context/preview`,
      headers: wsAuth,
      payload: {
        localRootName: 'demo',
        connectorVersion: '0.2.0',
        scanComplete: true,
        items: [itemA],
      },
    });
    expect(blocked.statusCode).toBe(401);
  }, 90_000);

  it('disconnect revokes credential and marks context non-active', async () => {
    appPromise = setup();
    const app = await appPromise;
    const suffix = Date.now() + 1;

    const register = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/register',
      payload: {
        email: `disc-${suffix}@example.com`,
        displayName: 'Disc User',
        password: 'password-disc-12',
      },
    });
    const user = register.json() as { token: string };
    const org = await app.inject({
      method: 'POST',
      url: '/api/v1/organizations',
      headers: authHeaders(user.token),
      payload: { name: `Disc Org ${suffix}` },
    });
    const organizationId = (org.json() as { organization: { id: string } }).organization.id;
    const project = await app.inject({
      method: 'POST',
      url: `/api/v1/organizations/${organizationId}/projects`,
      headers: authHeaders(user.token),
      payload: { name: `Disc Project ${suffix}` },
    });
    const projectId = (project.json() as { project: { id: string } }).project.id;
    const workspaceCreate = await app.inject({
      method: 'POST',
      url: `/api/v1/projects/${projectId}/workspaces`,
      headers: authHeaders(user.token),
      payload: { name: `Disc WS ${suffix}` },
    });
    const created = workspaceCreate.json() as {
      workspace: { id: string };
      enrollmentCode: string;
    };
    const enroll = await app.inject({
      method: 'POST',
      url: '/api/v1/workspaces/enroll',
      payload: { enrollmentCode: created.enrollmentCode },
    });
    const enrolled = enroll.json() as { credential: string };
    const workspaceId = created.workspace.id;

    await app.inject({
      method: 'PATCH',
      url: `/api/v1/workspaces/${workspaceId}/permissions`,
      headers: authHeaders(user.token),
      payload: {
        permissions: { allowInboundSync: true, shareContext: true, shareFiles: true },
      },
    });

    const item = {
      itemType: 'workspace_metadata' as const,
      relativePath: null,
      contentHash: 'meta-hash-000000001',
      contentText: '{}',
    };
    const preview = await app.inject({
      method: 'POST',
      url: `/api/v1/workspaces/${workspaceId}/context/preview`,
      headers: authHeaders(enrolled.credential),
      payload: {
        localRootName: 'demo',
        connectorVersion: '0.2.0',
        scanComplete: true,
        items: [item],
      },
    });
    const previewBody = preview.json() as { syncRunId: string; manifestHash: string };
    const approve = await app.inject({
      method: 'POST',
      url: `/api/v1/workspaces/${workspaceId}/context/approvals`,
      headers: authHeaders(enrolled.credential),
      payload: {
        syncRunId: previewBody.syncRunId,
        manifestHash: previewBody.manifestHash,
      },
    });
    const approval = approve.json() as { approvalId: string; approvalToken: string };
    await app.inject({
      method: 'POST',
      url: `/api/v1/workspaces/${workspaceId}/context/sync`,
      headers: authHeaders(enrolled.credential),
      payload: {
        syncRunId: previewBody.syncRunId,
        approvalId: approval.approvalId,
        approvalToken: approval.approvalToken,
        manifestHash: previewBody.manifestHash,
        scanComplete: true,
        localRootName: 'demo',
        connectorVersion: '0.2.0',
        items: [item],
        deletionManifest: [],
      },
    });

    const disconnect = await app.inject({
      method: 'POST',
      url: `/api/v1/workspaces/${workspaceId}/context/disconnect`,
      headers: authHeaders(enrolled.credential),
    });
    expect(disconnect.statusCode).toBe(200);

    const list = await app.inject({
      method: 'GET',
      url: `/api/v1/workspaces/${workspaceId}/context`,
      headers: authHeaders(user.token),
    });
    expect((list.json() as { items: unknown[] }).items).toHaveLength(0);

    const heartbeat = await app.inject({
      method: 'POST',
      url: `/api/v1/workspaces/${workspaceId}/heartbeat`,
      headers: authHeaders(enrolled.credential),
    });
    expect(heartbeat.statusCode).toBe(401);
  }, 60_000);
});
