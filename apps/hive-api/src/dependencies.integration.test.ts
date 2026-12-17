import { afterAll, describe, expect, it } from 'vitest';
import { loadApiConfig } from '@hive/config';
import { buildApp } from './app.js';

const runIntegration = process.env.HIVE_INTEGRATION === '1';

function authHeaders(token: string) {
  return { authorization: `Bearer ${token}` };
}

describe.runIf(runIntegration)('postgres dependency edges', () => {
  const setup = async () => buildApp({ config: loadApiConfig() });
  let appPromise: ReturnType<typeof setup> | undefined;

  afterAll(async () => {
    if (!appPromise) return;
    await (await appPromise).close();
  });

  it('records a path dependency and hides it after sticky removal', async () => {
    appPromise = setup();
    const app = await appPromise;
    const suffix = Date.now();

    const register = async (name: string) => {
      const response = await app.inject({
        method: 'POST',
        url: '/api/v1/auth/register',
        payload: {
          email: `dep-${name}-${suffix}@example.com`,
          displayName: name,
          password: `password-${name}-1`,
        },
      });
      expect(response.statusCode).toBe(201);
      return response.json() as { token: string };
    };

    const alice = await register('alice');
    const bob = await register('bob');

    const org = await app.inject({
      method: 'POST',
      url: '/api/v1/organizations',
      headers: authHeaders(alice.token),
      payload: { name: `Dep Org ${suffix}` },
    });
    const organizationId = (org.json() as { organization: { id: string } }).organization.id;
    const project = await app.inject({
      method: 'POST',
      url: `/api/v1/organizations/${organizationId}/projects`,
      headers: authHeaders(alice.token),
      payload: { name: `Dep Project ${suffix}` },
    });
    const projectId = (project.json() as { project: { id: string } }).project.id;
    const workspace = await app.inject({
      method: 'POST',
      url: `/api/v1/projects/${projectId}/workspaces`,
      headers: authHeaders(alice.token),
      payload: { name: `Dep WS ${suffix}` },
    });
    const created = workspace.json() as { workspace: { id: string }; enrollmentCode: string };
    const enroll = await app.inject({
      method: 'POST',
      url: '/api/v1/workspaces/enroll',
      payload: { enrollmentCode: created.enrollmentCode },
    });
    const credential = (enroll.json() as { credential: string }).credential;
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
          shareToProject: true,
        },
      },
    });

    const items = [
      {
        itemType: 'document' as const,
        relativePath: 'ops/app.ts',
        contentHash: 'dep-hash-app-0000001',
        contentText: 'helper lives in ops/lib.ts',
      },
      {
        itemType: 'document' as const,
        relativePath: 'ops/lib.ts',
        contentHash: 'dep-hash-lib-0000001',
        contentText: 'export const value = 1',
      },
      {
        itemType: 'document' as const,
        relativePath: 'notes.md',
        contentHash: 'dep-hash-notes-00001',
        contentText: 'the lib helper is mentioned here',
      },
      {
        itemType: 'document' as const,
        relativePath: '../secret',
        contentHash: 'dep-hash-trav-00001',
        contentText: 'traversal payload',
      },
      {
        itemType: 'document' as const,
        relativePath: 'ops/caller.ts',
        contentHash: 'dep-hash-call-00001',
        contentText: 'include ../secret and foo/../../other',
      },
    ];

    const preview = await app.inject({
      method: 'POST',
      url: `/api/v1/workspaces/${workspaceId}/context/preview`,
      headers: authHeaders(credential),
      payload: {
        localRootName: 'demo',
        connectorVersion: '0.7.0',
        scanComplete: true,
        items,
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
        connectorVersion: '0.7.0',
        items,
        deletionManifest: [],
      },
    });
    expect(sync.statusCode).toBe(200);

    const shared = await app.inject({
      method: 'GET',
      url: `/api/v1/projects/${projectId}/shared-context`,
      headers: authHeaders(alice.token),
    });
    expect(shared.statusCode).toBe(200);
    const shares = (
      shared.json() as {
        items: Array<{ id: string; relativePath: string | null; sourceContextItemId: string }>;
      }
    ).items;
    const lib = shares.find((item) => item.relativePath === 'ops/lib.ts');
    const appShare = shares.find((item) => item.relativePath === 'ops/app.ts');
    expect(lib).toBeTruthy();
    expect(appShare).toBeTruthy();

    expect(
      (
        await app.inject({
          method: 'POST',
          url: `/api/v1/projects/${projectId}/dependencies`,
          headers: authHeaders(bob.token),
        })
      ).statusCode,
    ).toBe(403);

    const recorded = await app.inject({
      method: 'POST',
      url: `/api/v1/projects/${projectId}/dependencies`,
      headers: authHeaders(alice.token),
    });
    expect(recorded.statusCode).toBe(200);
    expect((recorded.json() as { edgeCount: number }).edgeCount).toBe(1);

    const impact = await app.inject({
      method: 'GET',
      url: `/api/v1/projects/${projectId}/dependencies?contextItemId=${lib!.sourceContextItemId}`,
      headers: authHeaders(alice.token),
    });
    expect(impact.statusCode).toBe(200);
    expect(
      (impact.json() as { dependents: Array<{ label: string }> }).dependents.map(
        (item) => item.label,
      ),
    ).toEqual(['ops/app.ts']);

    expect(
      (
        await app.inject({
          method: 'GET',
          url: `/api/v1/projects/${projectId}/dependencies?contextItemId=${lib!.sourceContextItemId}`,
          headers: authHeaders(bob.token),
        })
      ).statusCode,
    ).toBe(403);

    const removed = await app.inject({
      method: 'DELETE',
      url: `/api/v1/projects/${projectId}/shared-context/${appShare!.id}`,
      headers: authHeaders(alice.token),
    });
    expect(removed.statusCode).toBe(200);

    const afterRemoval = await app.inject({
      method: 'GET',
      url: `/api/v1/projects/${projectId}/dependencies?contextItemId=${lib!.sourceContextItemId}`,
      headers: authHeaders(alice.token),
    });
    expect(afterRemoval.statusCode).toBe(200);
    expect((afterRemoval.json() as { dependents: unknown[] }).dependents).toEqual([]);
  }, 60_000);
});
