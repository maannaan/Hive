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
      connectorVersion: '0.6.0',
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
      connectorVersion: '0.6.0',
      items: [item],
      deletionManifest: [],
    },
  });
  expect(sync.statusCode).toBe(200);
}

describe.runIf(runIntegration)('context pack assembly', () => {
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

  it('assembles authorized packs with bounds, order, lifecycle, and safe omissions', async () => {
    appPromise = setup();
    const app = await appPromise;
    const suffix = Date.now();

    const registerA = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/register',
      payload: {
        email: `pack-a-${suffix}@example.com`,
        displayName: 'Pack A',
        password: 'password-pack-a1',
      },
    });
    const alice = registerA.json() as { token: string };
    const registerB = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/register',
      payload: {
        email: `pack-b-${suffix}@example.com`,
        displayName: 'Pack B',
        password: 'password-pack-b1',
      },
    });
    const bob = registerB.json() as { token: string };

    const org = await app.inject({
      method: 'POST',
      url: '/api/v1/organizations',
      headers: authHeaders(alice.token),
      payload: { name: `Pack Org ${suffix}` },
    });
    const organizationId = (org.json() as { organization: { id: string } }).organization.id;
    const project = await app.inject({
      method: 'POST',
      url: `/api/v1/organizations/${organizationId}/projects`,
      headers: authHeaders(alice.token),
      payload: { name: `Pack Project ${suffix}` },
    });
    const projectId = (project.json() as { project: { id: string } }).project.id;

    const bobOrg = await app.inject({
      method: 'POST',
      url: '/api/v1/organizations',
      headers: authHeaders(bob.token),
      payload: { name: `Pack Bob Org ${suffix}` },
    });
    const bobOrgId = (bobOrg.json() as { organization: { id: string } }).organization.id;
    const bobProject = await app.inject({
      method: 'POST',
      url: `/api/v1/organizations/${bobOrgId}/projects`,
      headers: authHeaders(bob.token),
      payload: { name: `Pack Bob Project ${suffix}` },
    });
    const bobProjectId = (bobProject.json() as { project: { id: string } }).project.id;

    const wsCreate = await app.inject({
      method: 'POST',
      url: `/api/v1/projects/${projectId}/workspaces`,
      headers: authHeaders(alice.token),
      payload: { name: `Pack WS ${suffix}` },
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

    await syncOneItem(app, credential, workspaceId, {
      itemType: 'document',
      relativePath: 'ops/alpha.md',
      contentHash: 'pack-hash-alpha-00001',
      contentText: 'alpha body one',
    });
    await syncOneItem(app, credential, workspaceId, {
      itemType: 'document',
      relativePath: 'ops/beta.md',
      contentHash: 'pack-hash-beta-000001',
      contentText: 'beta body two',
    });
    await syncOneItem(app, credential, workspaceId, {
      itemType: 'document',
      relativePath: 'ops/gamma.md',
      contentHash: 'pack-hash-gamma-00001',
      contentText: 'gamma body three',
    });

    const query = await app.inject({
      method: 'POST',
      url: `/api/v1/projects/${projectId}/context/query`,
      headers: authHeaders(alice.token),
      payload: { query: 'body', limit: 10 },
    });
    expect(query.statusCode).toBe(200);
    const evidence = (
      query.json() as {
        evidence: Array<{
          evidenceRef: { contextItemId: string; scope: string; shareId?: string };
          provenance: { relativePath: string | null; contentHash: string };
        }>;
      }
    ).evidence;
    expect(evidence.length).toBeGreaterThanOrEqual(3);

    const byPath = (path: string) => evidence.find((e) => e.provenance.relativePath === path)!;
    const alpha = byPath('ops/alpha.md');
    const beta = byPath('ops/beta.md');
    const gamma = byPath('ops/gamma.md');

    // Order preservation + first-wins dedupe + provenance + content
    const assemble = await app.inject({
      method: 'POST',
      url: `/api/v1/projects/${projectId}/context/assemble`,
      headers: authHeaders(alice.token),
      payload: {
        evidence: [
          {
            evidenceRef: {
              contextItemId: beta.evidenceRef.contextItemId,
              scope: 'project_shared',
              shareId: beta.evidenceRef.shareId,
            },
            expectedContentHash: beta.provenance.contentHash,
          },
          {
            evidenceRef: {
              contextItemId: alpha.evidenceRef.contextItemId,
              scope: 'project_shared',
              shareId: alpha.evidenceRef.shareId,
            },
          },
          {
            evidenceRef: {
              contextItemId: beta.evidenceRef.contextItemId,
              scope: 'project_shared',
              shareId: beta.evidenceRef.shareId,
            },
          },
          {
            evidenceRef: {
              contextItemId: gamma.evidenceRef.contextItemId,
              scope: 'project_shared',
              shareId: gamma.evidenceRef.shareId,
            },
          },
        ],
      },
    });
    expect(assemble.statusCode).toBe(200);
    const pack = assemble.json() as {
      schemaVersion: string;
      included: Array<{
        evidenceRef: { contextItemId: string };
        provenance: { contentHash: string; relativePath: string | null; workspaceName: string };
        contentText: string;
        contentChars: number;
      }>;
      omitted: Array<{ evidenceRef: { contextItemId: string }; reason: string }>;
      bounds: {
        maxItems: number;
        maxCharsPerItem: number;
        maxTotalChars: number;
        charCounting: string;
      };
      stats: { requested: number; included: number; omitted: number; totalContentChars: number };
    };
    expect(pack.schemaVersion).toBe('context_pack.v1');
    expect(pack.bounds).toEqual({
      maxItems: 10,
      maxCharsPerItem: 4096,
      maxTotalChars: 16384,
      charCounting: 'js_string_length_utf16',
    });
    expect(pack.included.map((i) => i.provenance.relativePath)).toEqual([
      'ops/beta.md',
      'ops/alpha.md',
      'ops/gamma.md',
    ]);
    expect(pack.omitted).toEqual([
      {
        evidenceRef: {
          contextItemId: beta.evidenceRef.contextItemId,
          scope: 'project_shared',
          shareId: beta.evidenceRef.shareId,
        },
        reason: 'duplicate',
      },
    ]);
    expect(pack.included[0]?.contentText).toBe('beta body two');
    expect(pack.included.every((i) => i.provenance.workspaceName.length > 0)).toBe(true);
    expect(pack.stats.requested).toBe(4);
    expect(pack.stats.included).toBe(3);

    // Hash mismatch → content_changed (no unverified content)
    const badHash = await app.inject({
      method: 'POST',
      url: `/api/v1/projects/${projectId}/context/assemble`,
      headers: authHeaders(alice.token),
      payload: {
        evidence: [
          {
            evidenceRef: {
              contextItemId: alpha.evidenceRef.contextItemId,
              scope: 'project_shared',
              shareId: alpha.evidenceRef.shareId,
            },
            expectedContentHash: 'pack-hash-WRONG-0000001',
          },
        ],
      },
    });
    expect(badHash.statusCode).toBe(200);
    expect((badHash.json() as { omitted: Array<{ reason: string }> }).omitted[0]?.reason).toBe(
      'content_changed',
    );
    expect((badHash.json() as { included: unknown[] }).included).toEqual([]);

    // Cross-tenant: bob cannot assemble alice project (403) / stolen share on bob project → unavailable
    expect(
      (
        await app.inject({
          method: 'POST',
          url: `/api/v1/projects/${projectId}/context/assemble`,
          headers: authHeaders(bob.token),
          payload: {
            evidence: [
              {
                evidenceRef: {
                  contextItemId: alpha.evidenceRef.contextItemId,
                  scope: 'project_shared',
                  shareId: alpha.evidenceRef.shareId,
                },
              },
            ],
          },
        })
      ).statusCode,
    ).toBe(403);

    const stolen = await app.inject({
      method: 'POST',
      url: `/api/v1/projects/${bobProjectId}/context/assemble`,
      headers: authHeaders(bob.token),
      payload: {
        evidence: [
          {
            evidenceRef: {
              contextItemId: alpha.evidenceRef.contextItemId,
              scope: 'project_shared',
              shareId: alpha.evidenceRef.shareId,
            },
          },
        ],
      },
    });
    expect(stolen.statusCode).toBe(200);
    expect((stolen.json() as { omitted: Array<{ reason: string }> }).omitted).toEqual([
      {
        evidenceRef: {
          contextItemId: alpha.evidenceRef.contextItemId,
          scope: 'project_shared',
          shareId: alpha.evidenceRef.shareId,
        },
        reason: 'unavailable',
      },
    ]);
    expect(JSON.stringify(stolen.json())).not.toContain('alpha body');

    // Scope mismatch at validation (workspace_local on project route)
    expect(
      (
        await app.inject({
          method: 'POST',
          url: `/api/v1/projects/${projectId}/context/assemble`,
          headers: authHeaders(alice.token),
          payload: {
            evidence: [
              {
                evidenceRef: {
                  contextItemId: alpha.evidenceRef.contextItemId,
                  scope: 'workspace_local',
                },
              },
            ],
          },
        })
      ).statusCode,
    ).toBe(400);

    // Validation: more than 10 refs is rejected
    const tooMany = await app.inject({
      method: 'POST',
      url: `/api/v1/projects/${projectId}/context/assemble`,
      headers: authHeaders(alice.token),
      payload: {
        evidence: Array.from({ length: 11 }).map(() => ({
          evidenceRef: {
            contextItemId: alpha.evidenceRef.contextItemId,
            scope: 'project_shared',
            shareId: alpha.evidenceRef.shareId,
          },
        })),
      },
    });
    expect(tooMany.statusCode).toBe(400);

    // Content exposure denied: documents omitted as content_not_exposed
    await app.inject({
      method: 'PATCH',
      url: `/api/v1/workspaces/${workspaceId}/permissions`,
      headers: authHeaders(alice.token),
      payload: {
        permissions: {
          allowInboundSync: true,
          shareContext: true,
          shareFiles: false,
          shareToProject: true,
        },
      },
    });
    const noExpose = await app.inject({
      method: 'POST',
      url: `/api/v1/projects/${projectId}/context/assemble`,
      headers: authHeaders(alice.token),
      payload: {
        evidence: [
          {
            evidenceRef: {
              contextItemId: alpha.evidenceRef.contextItemId,
              scope: 'project_shared',
              shareId: alpha.evidenceRef.shareId,
            },
          },
        ],
      },
    });
    expect(noExpose.statusCode).toBe(200);
    expect((noExpose.json() as { included: unknown[] }).included).toEqual([]);
    expect((noExpose.json() as { omitted: Array<{ reason: string }> }).omitted[0]?.reason).toBe(
      'content_not_exposed',
    );
    expect(JSON.stringify(noExpose.json())).not.toContain('alpha body one');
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

    // Per-item bounds: omit oversized without truncating
    const hugeHash = 'pack-hash-huge-00000001';
    const hugeText = 'H'.repeat(4097);
    await syncOneItem(app, credential, workspaceId, {
      itemType: 'document',
      relativePath: 'ops/huge.md',
      contentHash: hugeHash,
      contentText: hugeText,
    });
    const hugeQuery = await app.inject({
      method: 'POST',
      url: `/api/v1/projects/${projectId}/context/query`,
      headers: authHeaders(alice.token),
      payload: { query: 'HHHH', limit: 10 },
    });
    const hugeEv = (
      hugeQuery.json() as {
        evidence: Array<{
          evidenceRef: { contextItemId: string; shareId?: string };
          provenance: { relativePath: string | null };
        }>;
      }
    ).evidence.find((e) => e.provenance.relativePath === 'ops/huge.md')!;
    const hugePack = await app.inject({
      method: 'POST',
      url: `/api/v1/projects/${projectId}/context/assemble`,
      headers: authHeaders(alice.token),
      payload: {
        evidence: [
          {
            evidenceRef: {
              contextItemId: hugeEv.evidenceRef.contextItemId,
              scope: 'project_shared',
              shareId: hugeEv.evidenceRef.shareId,
            },
          },
        ],
      },
    });
    expect(hugePack.statusCode).toBe(200);
    const hugeBody = hugePack.json() as {
      included: unknown[];
      omitted: Array<{ reason: string }>;
    };
    expect(hugeBody.included).toEqual([]);
    expect(hugeBody.omitted[0]?.reason).toBe('bounds_exceeded');
    expect(JSON.stringify(hugeBody)).not.toContain(hugeText.slice(0, 32));

    // Sticky removal → unavailable on project assemble
    await app.inject({
      method: 'DELETE',
      url: `/api/v1/projects/${projectId}/shared-context/${alpha.evidenceRef.shareId}`,
      headers: authHeaders(alice.token),
    });
    const afterSticky = await app.inject({
      method: 'POST',
      url: `/api/v1/projects/${projectId}/context/assemble`,
      headers: authHeaders(alice.token),
      payload: {
        evidence: [
          {
            evidenceRef: {
              contextItemId: alpha.evidenceRef.contextItemId,
              scope: 'project_shared',
              shareId: alpha.evidenceRef.shareId,
            },
          },
        ],
      },
    });
    expect((afterSticky.json() as { omitted: Array<{ reason: string }> }).omitted[0]?.reason).toBe(
      'unavailable',
    );

    // Workspace assemble still works for sticky-removed item under accepted L1 ACL
    const wsAssemble = await app.inject({
      method: 'POST',
      url: `/api/v1/workspaces/${workspaceId}/context/assemble`,
      headers: authHeaders(alice.token),
      payload: {
        evidence: [
          {
            evidenceRef: {
              contextItemId: alpha.evidenceRef.contextItemId,
              scope: 'workspace_local',
            },
          },
          {
            evidenceRef: {
              contextItemId: beta.evidenceRef.contextItemId,
              scope: 'workspace_local',
            },
          },
        ],
      },
    });
    expect(wsAssemble.statusCode).toBe(200);
    const wsPack = wsAssemble.json() as {
      included: Array<{ contentText: string; provenance: { relativePath: string | null } }>;
    };
    expect(wsPack.included.map((i) => i.provenance.relativePath)).toEqual([
      'ops/alpha.md',
      'ops/beta.md',
    ]);
    expect(wsPack.included[0]?.contentText).toBe('alpha body one');

    // Delete beta → unavailable for both scopes
    await app.inject({
      method: 'DELETE',
      url: `/api/v1/context/${beta.evidenceRef.contextItemId}`,
      headers: authHeaders(alice.token),
    });
    const afterDelete = await app.inject({
      method: 'POST',
      url: `/api/v1/workspaces/${workspaceId}/context/assemble`,
      headers: authHeaders(alice.token),
      payload: {
        evidence: [
          {
            evidenceRef: {
              contextItemId: beta.evidenceRef.contextItemId,
              scope: 'workspace_local',
            },
          },
        ],
      },
    });
    expect((afterDelete.json() as { omitted: Array<{ reason: string }> }).omitted[0]?.reason).toBe(
      'unavailable',
    );

    // Disconnect → gamma unavailable
    await app.inject({
      method: 'POST',
      url: `/api/v1/workspaces/${workspaceId}/context/disconnect`,
      headers: authHeaders(credential),
    });
    const afterDisconnect = await app.inject({
      method: 'POST',
      url: `/api/v1/workspaces/${workspaceId}/context/assemble`,
      headers: authHeaders(alice.token),
      payload: {
        evidence: [
          {
            evidenceRef: {
              contextItemId: gamma.evidenceRef.contextItemId,
              scope: 'workspace_local',
            },
          },
        ],
      },
    });
    expect(
      (afterDisconnect.json() as { omitted: Array<{ reason: string }> }).omitted[0]?.reason,
    ).toBe('unavailable');

    // Mixed accessible/unavailable after lifecycle: alpha still active locally until disconnect revoked all
    // After disconnect all items revoked — pack all unavailable
    const mixed = await app.inject({
      method: 'POST',
      url: `/api/v1/workspaces/${workspaceId}/context/assemble`,
      headers: authHeaders(alice.token),
      payload: {
        evidence: [
          {
            evidenceRef: {
              contextItemId: alpha.evidenceRef.contextItemId,
              scope: 'workspace_local',
            },
          },
          {
            evidenceRef: {
              contextItemId: gamma.evidenceRef.contextItemId,
              scope: 'workspace_local',
            },
          },
        ],
      },
    });
    expect(mixed.statusCode).toBe(200);
    const mixedBody = mixed.json() as { included: unknown[]; omitted: Array<{ reason: string }> };
    expect(mixedBody.included).toEqual([]);
    expect(mixedBody.omitted.every((o) => o.reason === 'unavailable')).toBe(true);
  }, 180_000);

  it('enforces total content budget without partial truncation', async () => {
    appPromise = setup();
    const app = await appPromise;
    const suffix = Date.now() + 9;

    const register = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/register',
      payload: {
        email: `pack-budget-${suffix}@example.com`,
        displayName: 'Pack Budget',
        password: 'password-pack-budget1',
      },
    });
    const user = register.json() as { token: string };
    const org = await app.inject({
      method: 'POST',
      url: '/api/v1/organizations',
      headers: authHeaders(user.token),
      payload: { name: `Budget Org ${suffix}` },
    });
    const organizationId = (org.json() as { organization: { id: string } }).organization.id;
    const project = await app.inject({
      method: 'POST',
      url: `/api/v1/organizations/${organizationId}/projects`,
      headers: authHeaders(user.token),
      payload: { name: `Budget Project ${suffix}` },
    });
    const projectId = (project.json() as { project: { id: string } }).project.id;
    const wsCreate = await app.inject({
      method: 'POST',
      url: `/api/v1/projects/${projectId}/workspaces`,
      headers: authHeaders(user.token),
      payload: { name: `Budget WS ${suffix}` },
    });
    const created = wsCreate.json() as { workspace: { id: string }; enrollmentCode: string };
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

    // Five items of 4000 chars each → first four fit (16000), fifth exceeds total → omit
    const chunk = 'Z'.repeat(4000);
    for (let i = 0; i < 5; i += 1) {
      await syncOneItem(app, credential, workspaceId, {
        itemType: 'document',
        relativePath: `ops/budget-${i}.md`,
        contentHash: `pack-budget-hash-0000${i}`,
        contentText: chunk,
      });
    }

    const list = await app.inject({
      method: 'GET',
      url: `/api/v1/projects/${projectId}/shared-context?limit=10&offset=0`,
      headers: authHeaders(user.token),
    });
    const shares = (
      list.json() as {
        items: Array<{ id: string; sourceContextItemId: string; relativePath: string | null }>;
      }
    ).items
      .filter((i) => i.relativePath?.startsWith('ops/budget-'))
      .sort((a, b) => (a.relativePath ?? '').localeCompare(b.relativePath ?? ''));
    expect(shares.length).toBe(5);

    const packRes = await app.inject({
      method: 'POST',
      url: `/api/v1/projects/${projectId}/context/assemble`,
      headers: authHeaders(user.token),
      payload: {
        evidence: shares.map((s) => ({
          evidenceRef: {
            contextItemId: s.sourceContextItemId,
            scope: 'project_shared' as const,
            shareId: s.id,
          },
        })),
      },
    });
    expect(packRes.statusCode).toBe(200);
    const pack = packRes.json() as {
      included: Array<{ contentChars: number; provenance: { relativePath: string | null } }>;
      omitted: Array<{ reason: string }>;
      stats: { totalContentChars: number };
    };
    expect(pack.included).toHaveLength(4);
    expect(pack.omitted).toEqual([expect.objectContaining({ reason: 'bounds_exceeded' })]);
    expect(pack.stats.totalContentChars).toBe(16_000);
    expect(pack.included.every((i) => i.contentChars === 4000)).toBe(true);
  }, 180_000);
});
