import { afterAll, describe, expect, it } from 'vitest';
import { loadApiConfig } from '@hive/config';
import { buildApp } from './app.js';

const runIntegration = process.env.HIVE_INTEGRATION === '1';

function authHeaders(token: string) {
  return { authorization: `Bearer ${token}` };
}

async function syncOneItem(
  app: Awaited<ReturnType<typeof buildApp>>,
  credential: string,
  workspaceId: string,
  item: {
    itemType: 'document' | 'workspace_metadata';
    relativePath: string | null;
    contentHash: string;
    contentText: string;
  },
) {
  const preview = await app.inject({
    method: 'POST',
    url: `/api/v1/workspaces/${workspaceId}/context/preview`,
    headers: authHeaders(credential),
    payload: {
      localRootName: 'demo',
      connectorVersion: '0.3.0',
      scanComplete: true,
      items: [item],
    },
  });
  expect(preview.statusCode).toBe(200);
  const previewBody = preview.json() as { syncRunId: string; manifestHash: string };
  const approve = await app.inject({
    method: 'POST',
    url: `/api/v1/workspaces/${workspaceId}/context/approvals`,
    headers: authHeaders(credential),
    payload: {
      syncRunId: previewBody.syncRunId,
      manifestHash: previewBody.manifestHash,
    },
  });
  const approval = approve.json() as { approvalId: string; approvalToken: string };
  const sync = await app.inject({
    method: 'POST',
    url: `/api/v1/workspaces/${workspaceId}/context/sync`,
    headers: authHeaders(credential),
    payload: {
      syncRunId: previewBody.syncRunId,
      approvalId: approval.approvalId,
      approvalToken: approval.approvalToken,
      manifestHash: previewBody.manifestHash,
      scanComplete: true,
      localRootName: 'demo',
      connectorVersion: '0.3.0',
      items: [item],
      deletionManifest: [],
    },
  });
  expect(sync.statusCode).toBe(200);
}

describe.runIf(runIntegration)('shared project context', () => {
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

  it('enforces discovery, provenance, lifecycle, and cross-tenant denial', async () => {
    appPromise = setup();
    const app = await appPromise;
    const suffix = Date.now();

    const registerA = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/register',
      payload: {
        email: `share-a-${suffix}@example.com`,
        displayName: 'Share A',
        password: 'password-share-a1',
      },
    });
    const alice = registerA.json() as { token: string };

    const registerB = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/register',
      payload: {
        email: `share-b-${suffix}@example.com`,
        displayName: 'Share B',
        password: 'password-share-b1',
      },
    });
    const bob = registerB.json() as { token: string };

    const org = await app.inject({
      method: 'POST',
      url: '/api/v1/organizations',
      headers: authHeaders(alice.token),
      payload: { name: `Share Org ${suffix}` },
    });
    const organizationId = (org.json() as { organization: { id: string } }).organization.id;

    const project = await app.inject({
      method: 'POST',
      url: `/api/v1/organizations/${organizationId}/projects`,
      headers: authHeaders(alice.token),
      payload: { name: `Share Project ${suffix}` },
    });
    const projectId = (project.json() as { project: { id: string } }).project.id;

    const otherOrg = await app.inject({
      method: 'POST',
      url: '/api/v1/organizations',
      headers: authHeaders(bob.token),
      payload: { name: `Other Org ${suffix}` },
    });
    const otherOrgId = (otherOrg.json() as { organization: { id: string } }).organization.id;
    const otherProject = await app.inject({
      method: 'POST',
      url: `/api/v1/organizations/${otherOrgId}/projects`,
      headers: authHeaders(bob.token),
      payload: { name: `Other Project ${suffix}` },
    });
    const otherProjectId = (otherProject.json() as { project: { id: string } }).project.id;

    const wsCreate = await app.inject({
      method: 'POST',
      url: `/api/v1/projects/${projectId}/workspaces`,
      headers: authHeaders(alice.token),
      payload: { name: `Frontend ${suffix}` },
    });
    const created = wsCreate.json() as {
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
      headers: authHeaders(alice.token),
      payload: {
        permissions: {
          allowInboundSync: true,
          shareContext: true,
          shareFiles: true,
          shareToProject: false,
        },
      },
    });

    const item = {
      itemType: 'document' as const,
      relativePath: 'README.md',
      contentHash: 'share-hash-000000001',
      contentText: '# hello',
    };
    await syncOneItem(app, enrolled.credential, workspaceId, item);

    // Without shareToProject, discovery is empty.
    const emptyList = await app.inject({
      method: 'GET',
      url: `/api/v1/projects/${projectId}/shared-context`,
      headers: authHeaders(alice.token),
    });
    expect(emptyList.statusCode).toBe(200);
    expect((emptyList.json() as { total: number }).total).toBe(0);

    await app.inject({
      method: 'PATCH',
      url: `/api/v1/workspaces/${workspaceId}/permissions`,
      headers: authHeaders(alice.token),
      payload: { permissions: { shareToProject: true } },
    });

    const listed = await app.inject({
      method: 'GET',
      url: `/api/v1/projects/${projectId}/shared-context?limit=10&offset=0`,
      headers: authHeaders(alice.token),
    });
    expect(listed.statusCode).toBe(200);
    const listBody = listed.json() as {
      total: number;
      items: Array<{
        id: string;
        sourceWorkspaceId: string;
        sourceContextItemId: string;
        relativePath: string | null;
        contentHash: string;
      }>;
    };
    expect(listBody.total).toBe(1);
    expect(listBody.items[0]?.sourceWorkspaceId).toBe(workspaceId);
    expect(listBody.items[0]?.relativePath).toBe('README.md');
    const shareId = listBody.items[0]!.id;
    const sourceItemId = listBody.items[0]!.sourceContextItemId;

    const detail = await app.inject({
      method: 'GET',
      url: `/api/v1/projects/${projectId}/shared-context/${shareId}`,
      headers: authHeaders(alice.token),
    });
    expect(detail.statusCode).toBe(200);
    expect((detail.json() as { item: { contentText: string | null } }).item.contentText).toBe(
      '# hello',
    );

    // Cross-org denial
    const denied = await app.inject({
      method: 'GET',
      url: `/api/v1/projects/${projectId}/shared-context`,
      headers: authHeaders(bob.token),
    });
    expect(denied.statusCode).toBe(403);

    const wrongProject = await app.inject({
      method: 'GET',
      url: `/api/v1/projects/${otherProjectId}/shared-context/${shareId}`,
      headers: authHeaders(bob.token),
    });
    expect([403, 404]).toContain(wrongProject.statusCode);

    const invalidId = await app.inject({
      method: 'GET',
      url: `/api/v1/projects/${projectId}/shared-context/not-a-uuid`,
      headers: authHeaders(alice.token),
    });
    expect(invalidId.statusCode).toBe(400);

    // Source update refreshes hash on share
    const updatedItem = { ...item, contentHash: 'share-hash-000000002', contentText: '# v2' };
    await syncOneItem(app, enrolled.credential, workspaceId, updatedItem);
    const afterUpdate = await app.inject({
      method: 'GET',
      url: `/api/v1/projects/${projectId}/shared-context/${shareId}`,
      headers: authHeaders(alice.token),
    });
    expect(
      (afterUpdate.json() as { item: { contentHash: string; contentText: string | null } }).item
        .contentHash,
    ).toBe('share-hash-000000002');

    // Sticky remove: remains absent after sync and shareToProject toggle
    const remove = await app.inject({
      method: 'DELETE',
      url: `/api/v1/projects/${projectId}/shared-context/${shareId}`,
      headers: authHeaders(alice.token),
    });
    expect(remove.statusCode).toBe(200);
    await syncOneItem(app, enrolled.credential, workspaceId, updatedItem);
    const afterSync = await app.inject({
      method: 'GET',
      url: `/api/v1/projects/${projectId}/shared-context`,
      headers: authHeaders(alice.token),
    });
    expect((afterSync.json() as { total: number }).total).toBe(0);

    await app.inject({
      method: 'PATCH',
      url: `/api/v1/workspaces/${workspaceId}/permissions`,
      headers: authHeaders(alice.token),
      payload: { permissions: { shareToProject: false } },
    });
    await app.inject({
      method: 'PATCH',
      url: `/api/v1/workspaces/${workspaceId}/permissions`,
      headers: authHeaders(alice.token),
      payload: { permissions: { shareToProject: true } },
    });
    const afterToggle = await app.inject({
      method: 'GET',
      url: `/api/v1/projects/${projectId}/shared-context`,
      headers: authHeaders(alice.token),
    });
    expect((afterToggle.json() as { total: number }).total).toBe(0);

    // Cross-project reshare denied
    const badReshare = await app.inject({
      method: 'POST',
      url: `/api/v1/projects/${otherProjectId}/shared-context/reshare`,
      headers: authHeaders(bob.token),
      payload: { sourceContextItemId: sourceItemId },
    });
    expect([403, 404]).toContain(badReshare.statusCode);

    // Explicit reshare restores discovery
    const reshare = await app.inject({
      method: 'POST',
      url: `/api/v1/projects/${projectId}/shared-context/reshare`,
      headers: authHeaders(alice.token),
      payload: { sourceContextItemId: sourceItemId },
    });
    expect(reshare.statusCode).toBe(200);
    const shareId2 = (reshare.json() as { item: { id: string } }).item.id;
    const relisted = await app.inject({
      method: 'GET',
      url: `/api/v1/projects/${projectId}/shared-context`,
      headers: authHeaders(alice.token),
    });
    expect((relisted.json() as { total: number }).total).toBe(1);

    // Disconnect → stale, not discoverable
    const disconnect = await app.inject({
      method: 'POST',
      url: `/api/v1/workspaces/${workspaceId}/context/disconnect`,
      headers: authHeaders(enrolled.credential),
    });
    expect(disconnect.statusCode).toBe(200);
    const afterDisconnect = await app.inject({
      method: 'GET',
      url: `/api/v1/projects/${projectId}/shared-context`,
      headers: authHeaders(alice.token),
    });
    expect((afterDisconnect.json() as { total: number }).total).toBe(0);
    const status = await app.inject({
      method: 'GET',
      url: `/api/v1/projects/${projectId}/shared-context-status`,
      headers: authHeaders(alice.token),
    });
    expect((status.json() as { staleCount: number }).staleCount).toBeGreaterThanOrEqual(1);
    expect((status.json() as { discoverableCount: number }).discoverableCount).toBe(0);

    // Hidden stale detail
    const staleGet = await app.inject({
      method: 'GET',
      url: `/api/v1/projects/${projectId}/shared-context/${shareId2}`,
      headers: authHeaders(alice.token),
    });
    expect(staleGet.statusCode).toBe(404);
  }, 120_000);

  it('marks shares non-discoverable on revoke and source delete', async () => {
    appPromise = setup();
    const app = await appPromise;
    const suffix = Date.now() + 7;

    const register = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/register',
      payload: {
        email: `share-c-${suffix}@example.com`,
        displayName: 'Share C',
        password: 'password-share-c1',
      },
    });
    const user = register.json() as { token: string };
    const org = await app.inject({
      method: 'POST',
      url: '/api/v1/organizations',
      headers: authHeaders(user.token),
      payload: { name: `Share Org C ${suffix}` },
    });
    const organizationId = (org.json() as { organization: { id: string } }).organization.id;
    const project = await app.inject({
      method: 'POST',
      url: `/api/v1/organizations/${organizationId}/projects`,
      headers: authHeaders(user.token),
      payload: { name: `Share Project C ${suffix}` },
    });
    const projectId = (project.json() as { project: { id: string } }).project.id;
    const wsCreate = await app.inject({
      method: 'POST',
      url: `/api/v1/projects/${projectId}/workspaces`,
      headers: authHeaders(user.token),
      payload: { name: `Backend ${suffix}` },
    });
    const created = wsCreate.json() as {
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
        permissions: {
          allowInboundSync: true,
          shareContext: true,
          shareFiles: true,
          shareToProject: true,
        },
      },
    });

    await syncOneItem(app, enrolled.credential, workspaceId, {
      itemType: 'workspace_metadata',
      relativePath: null,
      contentHash: 'meta-share-00000001',
      contentText: '{}',
    });

    const listed = await app.inject({
      method: 'GET',
      url: `/api/v1/projects/${projectId}/shared-context`,
      headers: authHeaders(user.token),
    });
    expect((listed.json() as { total: number }).total).toBe(1);
    const shareId = (listed.json() as { items: Array<{ id: string; sourceContextItemId: string }> })
      .items[0]!;

    const clear = await app.inject({
      method: 'DELETE',
      url: `/api/v1/workspaces/${workspaceId}/context`,
      headers: authHeaders(user.token),
    });
    expect(clear.statusCode).toBe(200);
    const afterClear = await app.inject({
      method: 'GET',
      url: `/api/v1/projects/${projectId}/shared-context`,
      headers: authHeaders(user.token),
    });
    expect((afterClear.json() as { total: number }).total).toBe(0);

    // Sync again then revoke workspace
    await syncOneItem(app, enrolled.credential, workspaceId, {
      itemType: 'workspace_metadata',
      relativePath: null,
      contentHash: 'meta-share-00000002',
      contentText: '{}',
    });
    await app.inject({
      method: 'PATCH',
      url: `/api/v1/workspaces/${workspaceId}/permissions`,
      headers: authHeaders(user.token),
      payload: { permissions: { shareToProject: true } },
    });
    const beforeRevoke = await app.inject({
      method: 'GET',
      url: `/api/v1/projects/${projectId}/shared-context`,
      headers: authHeaders(user.token),
    });
    expect((beforeRevoke.json() as { total: number }).total).toBe(1);

    const revoke = await app.inject({
      method: 'POST',
      url: `/api/v1/workspaces/${workspaceId}/revoke`,
      headers: authHeaders(user.token),
    });
    expect(revoke.statusCode).toBe(200);
    const afterRevoke = await app.inject({
      method: 'GET',
      url: `/api/v1/projects/${projectId}/shared-context`,
      headers: authHeaders(user.token),
    });
    expect((afterRevoke.json() as { total: number }).total).toBe(0);
    void shareId;
  }, 90_000);

  it('paginates eligible shares only and restores after lifecycle clear+sync', async () => {
    appPromise = setup();
    const app = await appPromise;
    const suffix = Date.now() + 11;

    const register = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/register',
      payload: {
        email: `share-p-${suffix}@example.com`,
        displayName: 'Share P',
        password: 'password-share-p1',
      },
    });
    const user = register.json() as { token: string };
    const org = await app.inject({
      method: 'POST',
      url: '/api/v1/organizations',
      headers: authHeaders(user.token),
      payload: { name: `Share Org P ${suffix}` },
    });
    const organizationId = (org.json() as { organization: { id: string } }).organization.id;
    const project = await app.inject({
      method: 'POST',
      url: `/api/v1/organizations/${organizationId}/projects`,
      headers: authHeaders(user.token),
      payload: { name: `Share Project P ${suffix}` },
    });
    const projectId = (project.json() as { project: { id: string } }).project.id;
    const wsCreate = await app.inject({
      method: 'POST',
      url: `/api/v1/projects/${projectId}/workspaces`,
      headers: authHeaders(user.token),
      payload: { name: `Docs ${suffix}` },
    });
    const created = wsCreate.json() as {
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
        permissions: {
          allowInboundSync: true,
          shareContext: true,
          shareFiles: true,
          shareToProject: true,
        },
      },
    });

    // Sync three documents in one run
    const items = [
      {
        itemType: 'document' as const,
        relativePath: 'a.md',
        contentHash: 'page-hash-a-0000001',
        contentText: 'a',
      },
      {
        itemType: 'document' as const,
        relativePath: 'b.md',
        contentHash: 'page-hash-b-0000001',
        contentText: 'b',
      },
      {
        itemType: 'document' as const,
        relativePath: 'c.md',
        contentHash: 'page-hash-c-0000001',
        contentText: 'c',
      },
    ];
    const preview = await app.inject({
      method: 'POST',
      url: `/api/v1/workspaces/${workspaceId}/context/preview`,
      headers: authHeaders(enrolled.credential),
      payload: {
        localRootName: 'demo',
        connectorVersion: '0.3.1',
        scanComplete: true,
        items,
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
        connectorVersion: '0.3.1',
        items,
        deletionManifest: [],
      },
    });

    const page1 = await app.inject({
      method: 'GET',
      url: `/api/v1/projects/${projectId}/shared-context?limit=2&offset=0`,
      headers: authHeaders(user.token),
    });
    expect(page1.statusCode).toBe(200);
    const p1 = page1.json() as {
      total: number;
      items: Array<{ id: string; relativePath: string | null }>;
      limit: number;
      offset: number;
    };
    expect(p1.total).toBe(3);
    expect(p1.items).toHaveLength(2);
    expect(p1.limit).toBe(2);
    expect(p1.offset).toBe(0);

    const page2 = await app.inject({
      method: 'GET',
      url: `/api/v1/projects/${projectId}/shared-context?limit=2&offset=2`,
      headers: authHeaders(user.token),
    });
    const p2 = page2.json() as {
      total: number;
      items: Array<{ id: string }>;
    };
    expect(p2.total).toBe(3);
    expect(p2.items).toHaveLength(1);
    // Pages are disjoint
    expect(p1.items.map((i) => i.id)).not.toContain(p2.items[0]!.id);

    // Sticky remove one item; total eligible drops; pagination total follows eligible set
    const removedShareId = p1.items[0]!.id;
    await app.inject({
      method: 'DELETE',
      url: `/api/v1/projects/${projectId}/shared-context/${removedShareId}`,
      headers: authHeaders(user.token),
    });
    // Sync again must not restore sticky removal
    await syncOneItem(app, enrolled.credential, workspaceId, items[0]!);
    const afterSticky = await app.inject({
      method: 'GET',
      url: `/api/v1/projects/${projectId}/shared-context?limit=10&offset=0`,
      headers: authHeaders(user.token),
    });
    expect((afterSticky.json() as { total: number }).total).toBe(2);

    // Lifecycle clear + sync restores only non-sticky shares (the two remaining stay;
    // sticky one stays out until reshare)
    await app.inject({
      method: 'DELETE',
      url: `/api/v1/workspaces/${workspaceId}/context`,
      headers: authHeaders(user.token),
    });
    const preview2 = await app.inject({
      method: 'POST',
      url: `/api/v1/workspaces/${workspaceId}/context/preview`,
      headers: authHeaders(enrolled.credential),
      payload: {
        localRootName: 'demo',
        connectorVersion: '0.3.1',
        scanComplete: true,
        items,
      },
    });
    const preview2Body = preview2.json() as { syncRunId: string; manifestHash: string };
    const approve2 = await app.inject({
      method: 'POST',
      url: `/api/v1/workspaces/${workspaceId}/context/approvals`,
      headers: authHeaders(enrolled.credential),
      payload: {
        syncRunId: preview2Body.syncRunId,
        manifestHash: preview2Body.manifestHash,
      },
    });
    const approval2 = approve2.json() as { approvalId: string; approvalToken: string };
    await app.inject({
      method: 'POST',
      url: `/api/v1/workspaces/${workspaceId}/context/sync`,
      headers: authHeaders(enrolled.credential),
      payload: {
        syncRunId: preview2Body.syncRunId,
        approvalId: approval2.approvalId,
        approvalToken: approval2.approvalToken,
        manifestHash: preview2Body.manifestHash,
        scanComplete: true,
        localRootName: 'demo',
        connectorVersion: '0.3.1',
        items,
        deletionManifest: [],
      },
    });

    const afterRecreate = await app.inject({
      method: 'GET',
      url: `/api/v1/projects/${projectId}/shared-context`,
      headers: authHeaders(user.token),
    });
    // Sticky opt-out on first item survives source clear+recreation (same item id).
    expect((afterRecreate.json() as { total: number }).total).toBe(2);

    const local = await app.inject({
      method: 'GET',
      url: `/api/v1/workspaces/${workspaceId}/context`,
      headers: authHeaders(user.token),
    });
    const localItems = (
      local.json() as { items: Array<{ id: string; relativePath: string | null }> }
    ).items;
    const stickySource = localItems.find((i) => i.relativePath === 'a.md');
    expect(stickySource).toBeTruthy();

    const reshare = await app.inject({
      method: 'POST',
      url: `/api/v1/projects/${projectId}/shared-context/reshare`,
      headers: authHeaders(user.token),
      payload: { sourceContextItemId: stickySource!.id },
    });
    expect(reshare.statusCode).toBe(200);
    const finalList = await app.inject({
      method: 'GET',
      url: `/api/v1/projects/${projectId}/shared-context`,
      headers: authHeaders(user.token),
    });
    expect((finalList.json() as { total: number }).total).toBe(3);
  }, 120_000);

  it('aligns project context list with shared-context and search eligibility (H4)', async () => {
    appPromise = setup();
    const app = await appPromise;
    const suffix = Date.now() + 41;

    const register = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/register',
      payload: {
        email: `share-h4-${suffix}@example.com`,
        displayName: 'Share H4',
        password: 'password-share-h41',
      },
    });
    const user = register.json() as { token: string };

    const org = await app.inject({
      method: 'POST',
      url: '/api/v1/organizations',
      headers: authHeaders(user.token),
      payload: { name: `H4 Org ${suffix}` },
    });
    const organizationId = (org.json() as { organization: { id: string } }).organization.id;
    const project = await app.inject({
      method: 'POST',
      url: `/api/v1/organizations/${organizationId}/projects`,
      headers: authHeaders(user.token),
      payload: { name: `H4 Project ${suffix}` },
    });
    const projectId = (project.json() as { project: { id: string } }).project.id;

    async function createEnrolledWorkspace(name: string) {
      const wsCreate = await app.inject({
        method: 'POST',
        url: `/api/v1/projects/${projectId}/workspaces`,
        headers: authHeaders(user.token),
        payload: { name },
      });
      const created = wsCreate.json() as {
        workspace: { id: string };
        enrollmentCode: string;
      };
      const enroll = await app.inject({
        method: 'POST',
        url: '/api/v1/workspaces/enroll',
        payload: { enrollmentCode: created.enrollmentCode },
      });
      return {
        workspaceId: created.workspace.id,
        credential: (enroll.json() as { credential: string }).credential,
      };
    }

    const shared = await createEnrolledWorkspace(`H4 Shared ${suffix}`);
    const privateWs = await createEnrolledWorkspace(`H4 Private ${suffix}`);

    await app.inject({
      method: 'PATCH',
      url: `/api/v1/workspaces/${shared.workspaceId}/permissions`,
      headers: authHeaders(user.token),
      payload: {
        permissions: {
          allowInboundSync: true,
          shareContext: true,
          shareFiles: true,
          shareToProject: true,
        },
      },
    });
    await app.inject({
      method: 'PATCH',
      url: `/api/v1/workspaces/${privateWs.workspaceId}/permissions`,
      headers: authHeaders(user.token),
      payload: {
        permissions: {
          allowInboundSync: true,
          shareContext: true,
          shareFiles: true,
          shareToProject: false,
        },
      },
    });

    await syncOneItem(app, shared.credential, shared.workspaceId, {
      itemType: 'document',
      relativePath: 'eligible.md',
      contentHash: 'h4-hash-eligible-0001',
      contentText: 'h4eligiblebody token',
    });
    await syncOneItem(app, shared.credential, shared.workspaceId, {
      itemType: 'document',
      relativePath: 'sticky.md',
      contentHash: 'h4-hash-sticky-0001',
      contentText: 'h4stickybody token',
    });
    await syncOneItem(app, privateWs.credential, privateWs.workspaceId, {
      itemType: 'document',
      relativePath: 'private.md',
      contentHash: 'h4-hash-private-0001',
      contentText: 'h4privatebody token',
    });

    async function projectListIds() {
      const res = await app.inject({
        method: 'GET',
        url: `/api/v1/projects/${projectId}/context`,
        headers: authHeaders(user.token),
      });
      expect(res.statusCode).toBe(200);
      return (res.json() as { items: Array<{ id: string; relativePath: string | null }> }).items;
    }

    async function sharedListIds() {
      const res = await app.inject({
        method: 'GET',
        url: `/api/v1/projects/${projectId}/shared-context?limit=100&offset=0`,
        headers: authHeaders(user.token),
      });
      expect(res.statusCode).toBe(200);
      const body = res.json() as {
        total: number;
        items: Array<{ sourceContextItemId: string; relativePath: string | null }>;
      };
      return body;
    }

    async function searchIds(q: string) {
      const res = await app.inject({
        method: 'GET',
        url: `/api/v1/projects/${projectId}/context/search?q=${encodeURIComponent(q)}&limit=50`,
        headers: authHeaders(user.token),
      });
      expect(res.statusCode).toBe(200);
      return res.json() as {
        total: number;
        results: Array<{ contextItemId: string; relativePath: string | null }>;
      };
    }

    // Eligible share appears; private workspace item does not
    let listItems = await projectListIds();
    let sharedBody = await sharedListIds();
    expect(listItems.map((i) => i.relativePath).sort()).toEqual(['eligible.md', 'sticky.md']);
    expect(listItems.some((i) => i.relativePath === 'private.md')).toBe(false);
    expect(sharedBody.total).toBe(2);
    expect(listItems.map((i) => i.id).sort()).toEqual(
      sharedBody.items.map((i) => i.sourceContextItemId).sort(),
    );

    const searchEligible = await searchIds('h4eligiblebody');
    expect(searchEligible.results.some((r) => r.relativePath === 'eligible.md')).toBe(true);
    expect(searchEligible.results.some((r) => r.relativePath === 'private.md')).toBe(false);

    // Sticky remove: excluded from list, shared-context, and search; survives resync
    const stickyShareRow = (
      (
        await app.inject({
          method: 'GET',
          url: `/api/v1/projects/${projectId}/shared-context`,
          headers: authHeaders(user.token),
        })
      ).json() as {
        items: Array<{ id: string; sourceContextItemId: string; relativePath: string | null }>;
      }
    ).items.find((i) => i.relativePath === 'sticky.md');
    expect(stickyShareRow).toBeTruthy();
    const stickyItemId = stickyShareRow!.sourceContextItemId;

    const remove = await app.inject({
      method: 'DELETE',
      url: `/api/v1/projects/${projectId}/shared-context/${stickyShareRow!.id}`,
      headers: authHeaders(user.token),
    });
    expect(remove.statusCode).toBe(200);

    await syncOneItem(app, shared.credential, shared.workspaceId, {
      itemType: 'document',
      relativePath: 'sticky.md',
      contentHash: 'h4-hash-sticky-0002',
      contentText: 'h4stickybody token refreshed',
    });

    listItems = await projectListIds();
    sharedBody = await sharedListIds();
    expect(listItems.map((i) => i.relativePath)).toEqual(['eligible.md']);
    expect(sharedBody.total).toBe(1);
    expect(listItems.map((i) => i.id)).toEqual(sharedBody.items.map((i) => i.sourceContextItemId));
    const searchSticky = await searchIds('h4stickybody');
    expect(searchSticky.total).toBe(0);
    expect(searchSticky.results.some((r) => r.contextItemId === stickyItemId)).toBe(false);

    // shareToProject=false excludes remaining eligible item from all three surfaces
    await app.inject({
      method: 'PATCH',
      url: `/api/v1/workspaces/${shared.workspaceId}/permissions`,
      headers: authHeaders(user.token),
      payload: { permissions: { shareToProject: false } },
    });
    listItems = await projectListIds();
    sharedBody = await sharedListIds();
    expect(listItems).toEqual([]);
    expect(sharedBody.total).toBe(0);
    expect((await searchIds('h4eligiblebody')).total).toBe(0);

    // Re-enable sharing + explicit reshare restores sticky item when otherwise eligible
    await app.inject({
      method: 'PATCH',
      url: `/api/v1/workspaces/${shared.workspaceId}/permissions`,
      headers: authHeaders(user.token),
      payload: { permissions: { shareToProject: true } },
    });
    // Sticky opt-out survives shareToProject toggle — still absent until explicit reshare
    listItems = await projectListIds();
    expect(listItems.some((i) => i.id === stickyItemId)).toBe(false);

    const reshare = await app.inject({
      method: 'POST',
      url: `/api/v1/projects/${projectId}/shared-context/reshare`,
      headers: authHeaders(user.token),
      payload: { sourceContextItemId: stickyItemId },
    });
    expect(reshare.statusCode).toBe(200);

    listItems = await projectListIds();
    sharedBody = await sharedListIds();
    expect(listItems.map((i) => i.id).sort()).toEqual(
      sharedBody.items.map((i) => i.sourceContextItemId).sort(),
    );
    expect(listItems.some((i) => i.id === stickyItemId)).toBe(true);
    expect(
      (await searchIds('h4stickybody')).results.some((r) => r.contextItemId === stickyItemId),
    ).toBe(true);

    // Deleted source excluded from list/shared/search
    const eligibleId = listItems.find((i) => i.relativePath === 'eligible.md')!.id;
    await app.inject({
      method: 'DELETE',
      url: `/api/v1/context/${eligibleId}`,
      headers: authHeaders(user.token),
    });
    listItems = await projectListIds();
    sharedBody = await sharedListIds();
    expect(listItems.some((i) => i.id === eligibleId)).toBe(false);
    expect(sharedBody.items.some((i) => i.sourceContextItemId === eligibleId)).toBe(false);
    expect(
      (await searchIds('h4eligiblebody')).results.some((r) => r.contextItemId === eligibleId),
    ).toBe(false);
    // Ineligible deleted item must not inflate shared total
    expect(sharedBody.total).toBe(listItems.length);

    // Disconnect → stale: remaining shares leave all three surfaces
    await app.inject({
      method: 'POST',
      url: `/api/v1/workspaces/${shared.workspaceId}/context/disconnect`,
      headers: authHeaders(shared.credential),
    });
    listItems = await projectListIds();
    sharedBody = await sharedListIds();
    expect(listItems).toEqual([]);
    expect(sharedBody.total).toBe(0);
    expect((await searchIds('h4stickybody')).total).toBe(0);
  }, 180_000);
});
