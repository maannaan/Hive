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
      connectorVersion: '0.5.0',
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
      connectorVersion: '0.5.0',
      items: [item],
      deletionManifest: [],
    },
  });
  expect(sync.statusCode).toBe(200);
}

describe.runIf(runIntegration)('context query evidence layer', () => {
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

  it('returns typed evidence with authz, lifecycle, and provenance guarantees', async () => {
    appPromise = setup();
    const app = await appPromise;
    const suffix = Date.now();

    const registerA = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/register',
      payload: {
        email: `evidence-a-${suffix}@example.com`,
        displayName: 'Evidence A',
        password: 'password-evidence-a1',
      },
    });
    const alice = registerA.json() as { token: string };

    const registerB = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/register',
      payload: {
        email: `evidence-b-${suffix}@example.com`,
        displayName: 'Evidence B',
        password: 'password-evidence-b1',
      },
    });
    const bob = registerB.json() as { token: string };

    const org = await app.inject({
      method: 'POST',
      url: '/api/v1/organizations',
      headers: authHeaders(alice.token),
      payload: { name: `Evidence Org ${suffix}` },
    });
    const organizationId = (org.json() as { organization: { id: string } }).organization.id;
    const project = await app.inject({
      method: 'POST',
      url: `/api/v1/organizations/${organizationId}/projects`,
      headers: authHeaders(alice.token),
      payload: { name: `Evidence Project ${suffix}` },
    });
    const projectId = (project.json() as { project: { id: string } }).project.id;

    const otherOrg = await app.inject({
      method: 'POST',
      url: '/api/v1/organizations',
      headers: authHeaders(bob.token),
      payload: { name: `Other Evidence Org ${suffix}` },
    });
    const otherOrgId = (otherOrg.json() as { organization: { id: string } }).organization.id;
    const otherProject = await app.inject({
      method: 'POST',
      url: `/api/v1/organizations/${otherOrgId}/projects`,
      headers: authHeaders(bob.token),
      payload: { name: `Other Evidence Project ${suffix}` },
    });
    const otherProjectId = (otherProject.json() as { project: { id: string } }).project.id;

    async function enrollWorkspace(name: string) {
      const created = (
        await app.inject({
          method: 'POST',
          url: `/api/v1/projects/${projectId}/workspaces`,
          headers: authHeaders(alice.token),
          payload: { name },
        })
      ).json() as { workspace: { id: string }; enrollmentCode: string };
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

    const shared = await enrollWorkspace(`Evidence Shared ${suffix}`);
    const privateWs = await enrollWorkspace(`Evidence Private ${suffix}`);

    await app.inject({
      method: 'PATCH',
      url: `/api/v1/workspaces/${shared.workspaceId}/permissions`,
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
    await app.inject({
      method: 'PATCH',
      url: `/api/v1/workspaces/${privateWs.workspaceId}/permissions`,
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

    await syncOneItem(app, shared.credential, shared.workspaceId, {
      itemType: 'document',
      relativePath: 'ops/nginx-incident.md',
      contentHash: 'evidence-hash-shared-0001',
      contentText: 'deployment incident nginx playbook',
    });
    await syncOneItem(app, privateWs.credential, privateWs.workspaceId, {
      itemType: 'document',
      relativePath: 'secret/nginx-private.md',
      contentHash: 'evidence-hash-private-0001',
      contentText: 'deployment incident nginx private notes',
    });

    // Unauthenticated fails
    const unauth = await app.inject({
      method: 'POST',
      url: `/api/v1/projects/${projectId}/context/query`,
      payload: { query: 'nginx' },
    });
    expect(unauth.statusCode).toBe(401);

    // Authenticated project query succeeds with typed evidence
    const projectQuery = await app.inject({
      method: 'POST',
      url: `/api/v1/projects/${projectId}/context/query`,
      headers: authHeaders(alice.token),
      payload: { query: 'nginx', limit: 10, offset: 0 },
    });
    expect(projectQuery.statusCode).toBe(200);
    const projectBody = projectQuery.json() as {
      schemaVersion: string;
      evidence: Array<{
        type: string;
        evidenceRef: {
          contextItemId: string;
          scope: string;
          shareId?: string;
        };
        provenance: {
          projectId: string;
          workspaceId: string;
          workspaceName: string;
          itemType: string;
          relativePath: string | null;
          contentHash: string;
        };
        title: string | null;
        snippet?: string | null;
        retrieval: { score: number; matchReasons: string[] };
      }>;
      total: number;
      bounds: {
        candidateCap: number;
        completeness: string;
      };
      normalizedQuery: string;
    };
    expect(projectBody.schemaVersion).toBe('context_evidence.v1');
    expect(projectBody.bounds.candidateCap).toBe(5000);
    expect(projectBody.bounds.completeness).toBe('bounded_candidate_window');
    expect(projectBody.evidence.length).toBeGreaterThanOrEqual(1);
    expect(projectBody.evidence.every((e) => e.type === 'context_item')).toBe(true);
    expect(projectBody.evidence.every((e) => e.evidenceRef.scope === 'project_shared')).toBe(true);
    expect(projectBody.evidence.every((e) => Boolean(e.evidenceRef.shareId))).toBe(true);
    expect(
      projectBody.evidence.some((e) => e.provenance.relativePath === 'secret/nginx-private.md'),
    ).toBe(false);
    expect(
      projectBody.evidence.some((e) => e.provenance.relativePath === 'ops/nginx-incident.md'),
    ).toBe(true);
    const sharedEvidence = projectBody.evidence.find(
      (e) => e.provenance.relativePath === 'ops/nginx-incident.md',
    )!;
    expect(sharedEvidence.provenance.projectId).toBe(projectId);
    expect(sharedEvidence.provenance.workspaceId).toBe(shared.workspaceId);
    expect(sharedEvidence.retrieval.score).toBeGreaterThan(0);
    expect(sharedEvidence.retrieval.matchReasons.length).toBeGreaterThan(0);
    // No full source body field — only optional bounded snippet
    expect(sharedEvidence).not.toHaveProperty('contentText');
    expect(Object.keys(sharedEvidence).sort()).toEqual(
      ['evidenceRef', 'provenance', 'retrieval', 'snippet', 'title', 'type'].sort(),
    );

    // Deterministic: identical request → equivalent evidence (excluding request ids)
    const projectQueryAgain = await app.inject({
      method: 'POST',
      url: `/api/v1/projects/${projectId}/context/query`,
      headers: authHeaders(alice.token),
      payload: { query: 'nginx', limit: 10, offset: 0 },
    });
    expect(projectQueryAgain.json()).toEqual(projectBody);

    // Score/reasons match M4 search
    const m4Search = await app.inject({
      method: 'GET',
      url: `/api/v1/projects/${projectId}/context/search?q=nginx&limit=10&offset=0`,
      headers: authHeaders(alice.token),
    });
    const m4Body = m4Search.json() as {
      results: Array<{
        contextItemId: string;
        score: number;
        matchReasons: string[];
        shareId?: string;
      }>;
    };
    const m4Hit = m4Body.results.find(
      (r) => r.contextItemId === sharedEvidence.evidenceRef.contextItemId,
    )!;
    expect(sharedEvidence.retrieval.score).toBe(m4Hit.score);
    expect(sharedEvidence.retrieval.matchReasons).toEqual(m4Hit.matchReasons);
    expect(sharedEvidence.evidenceRef.shareId).toBe(m4Hit.shareId);

    // Cross-project denied
    expect(
      (
        await app.inject({
          method: 'POST',
          url: `/api/v1/projects/${projectId}/context/query`,
          headers: authHeaders(bob.token),
          payload: { query: 'nginx' },
        })
      ).statusCode,
    ).toBe(403);

    // Workspace query succeeds for local private content
    const wsQuery = await app.inject({
      method: 'POST',
      url: `/api/v1/workspaces/${privateWs.workspaceId}/context/query`,
      headers: authHeaders(alice.token),
      payload: { query: 'nginx' },
    });
    expect(wsQuery.statusCode).toBe(200);
    const wsBody = wsQuery.json() as {
      evidence: Array<{
        evidenceRef: { contextItemId: string; scope: string; shareId?: string };
        provenance: { relativePath: string | null; workspaceId: string };
      }>;
    };
    expect(
      wsBody.evidence.some((e) => e.provenance.relativePath === 'secret/nginx-private.md'),
    ).toBe(true);
    expect(wsBody.evidence.every((e) => e.evidenceRef.scope === 'workspace_local')).toBe(true);
    expect(wsBody.evidence.every((e) => e.evidenceRef.shareId === undefined)).toBe(true);

    // Cross-workspace denied
    expect(
      (
        await app.inject({
          method: 'POST',
          url: `/api/v1/workspaces/${privateWs.workspaceId}/context/query`,
          headers: authHeaders(bob.token),
          payload: { query: 'nginx' },
        })
      ).statusCode,
    ).toBe(403);

    // Validation
    expect(
      (
        await app.inject({
          method: 'POST',
          url: `/api/v1/projects/${projectId}/context/query`,
          headers: authHeaders(alice.token),
          payload: { query: '   ' },
        })
      ).statusCode,
    ).toBe(400);
    expect(
      (
        await app.inject({
          method: 'POST',
          url: `/api/v1/projects/${projectId}/context/query`,
          headers: authHeaders(alice.token),
          payload: { query: 'a'.repeat(201) },
        })
      ).statusCode,
    ).toBe(400);
    expect(
      (
        await app.inject({
          method: 'POST',
          url: `/api/v1/projects/${projectId}/context/query`,
          headers: authHeaders(alice.token),
          payload: { query: 'nginx', limit: 51 },
        })
      ).statusCode,
    ).toBe(400);

    // Sticky removal excludes from query; evidence ref cannot bypass via shared get
    const sharedList = await app.inject({
      method: 'GET',
      url: `/api/v1/projects/${projectId}/shared-context`,
      headers: authHeaders(alice.token),
    });
    const share = (
      sharedList.json() as {
        items: Array<{ id: string; sourceContextItemId: string; relativePath: string | null }>;
      }
    ).items.find((i) => i.relativePath === 'ops/nginx-incident.md')!;
    await app.inject({
      method: 'DELETE',
      url: `/api/v1/projects/${projectId}/shared-context/${share.id}`,
      headers: authHeaders(alice.token),
    });

    const afterSticky = await app.inject({
      method: 'POST',
      url: `/api/v1/projects/${projectId}/context/query`,
      headers: authHeaders(alice.token),
      payload: { query: 'nginx' },
    });
    expect(
      (
        afterSticky.json() as { evidence: Array<{ evidenceRef: { contextItemId: string } }> }
      ).evidence.some((e) => e.evidenceRef.contextItemId === share.sourceContextItemId),
    ).toBe(false);

    const staleShareGet = await app.inject({
      method: 'GET',
      url: `/api/v1/projects/${projectId}/shared-context/${share.id}`,
      headers: authHeaders(alice.token),
    });
    expect(staleShareGet.statusCode).toBe(404);

    // Bob cannot use evidence ref against his project
    expect(
      (
        await app.inject({
          method: 'GET',
          url: `/api/v1/projects/${otherProjectId}/shared-context/${share.id}`,
          headers: authHeaders(bob.token),
        })
      ).statusCode,
    ).toBeGreaterThanOrEqual(403);

    // Reshare then disconnect → excluded again
    await app.inject({
      method: 'POST',
      url: `/api/v1/projects/${projectId}/shared-context/reshare`,
      headers: authHeaders(alice.token),
      payload: { sourceContextItemId: share.sourceContextItemId },
    });
    await app.inject({
      method: 'POST',
      url: `/api/v1/workspaces/${shared.workspaceId}/context/disconnect`,
      headers: authHeaders(shared.credential),
    });
    const afterDisconnect = await app.inject({
      method: 'POST',
      url: `/api/v1/projects/${projectId}/context/query`,
      headers: authHeaders(alice.token),
      payload: { query: 'nginx' },
    });
    expect((afterDisconnect.json() as { total: number }).total).toBe(0);
  }, 180_000);

  it('reauthorizes evidence refs after delete/disconnect and blocks cross-tenant inspection', async () => {
    appPromise = setup();
    const app = await appPromise;
    const suffix = Date.now() + 77;

    const registerA = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/register',
      payload: {
        email: `evidence-sec-a-${suffix}@example.com`,
        displayName: 'Evidence Sec A',
        password: 'password-evidence-sa1',
      },
    });
    const alice = registerA.json() as { token: string };
    const registerB = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/register',
      payload: {
        email: `evidence-sec-b-${suffix}@example.com`,
        displayName: 'Evidence Sec B',
        password: 'password-evidence-sb1',
      },
    });
    const bob = registerB.json() as { token: string };

    const org = await app.inject({
      method: 'POST',
      url: '/api/v1/organizations',
      headers: authHeaders(alice.token),
      payload: { name: `Evidence Sec Org ${suffix}` },
    });
    const organizationId = (org.json() as { organization: { id: string } }).organization.id;
    const project = await app.inject({
      method: 'POST',
      url: `/api/v1/organizations/${organizationId}/projects`,
      headers: authHeaders(alice.token),
      payload: { name: `Evidence Sec Project ${suffix}` },
    });
    const projectId = (project.json() as { project: { id: string } }).project.id;

    const wsCreate = await app.inject({
      method: 'POST',
      url: `/api/v1/projects/${projectId}/workspaces`,
      headers: authHeaders(alice.token),
      payload: { name: `Evidence Sec WS ${suffix}` },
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
      relativePath: 'ops/keep.md',
      contentHash: 'evidence-sec-keep-0001',
      contentText: 'alpha keep evidence',
    });
    await syncOneItem(app, credential, workspaceId, {
      itemType: 'document',
      relativePath: 'ops/drop.md',
      contentHash: 'evidence-sec-drop-0001',
      contentText: 'alpha drop evidence',
    });

    const query = await app.inject({
      method: 'POST',
      url: `/api/v1/projects/${projectId}/context/query`,
      headers: authHeaders(alice.token),
      payload: { query: 'alpha' },
    });
    expect(query.statusCode).toBe(200);
    const body = query.json() as {
      evidence: Array<{
        evidenceRef: { contextItemId: string; shareId?: string };
        provenance: { relativePath: string | null };
        snippet?: string | null;
      }>;
      total: number;
      bounds: { candidateCap: number; completeness: string };
    };
    expect(body.bounds).toEqual({
      candidateCap: 5000,
      maxQueryLength: 200,
      maxLimit: 50,
      maxSnippetLength: 240,
      completeness: 'bounded_candidate_window',
    });
    expect(body.evidence.every((e) => !('contentText' in e))).toBe(true);

    const dropEvidence = body.evidence.find((e) => e.provenance.relativePath === 'ops/drop.md');
    const keepEvidence = body.evidence.find((e) => e.provenance.relativePath === 'ops/keep.md');
    expect(dropEvidence).toBeTruthy();
    expect(keepEvidence).toBeTruthy();
    const dropId = dropEvidence!.evidenceRef.contextItemId;
    const keepId = keepEvidence!.evidenceRef.contextItemId;
    const keepShareId = keepEvidence!.evidenceRef.shareId!;

    // Cross-tenant: stolen contextItemId / shareId cannot inspect content
    expect(
      (
        await app.inject({
          method: 'GET',
          url: `/api/v1/context/${keepId}`,
          headers: authHeaders(bob.token),
        })
      ).statusCode,
    ).toBe(403);
    expect(
      (
        await app.inject({
          method: 'GET',
          url: `/api/v1/projects/${projectId}/shared-context/${keepShareId}`,
          headers: authHeaders(bob.token),
        })
      ).statusCode,
    ).toBe(403);

    // Delete source → evidence ref inspection fails; query excludes
    await app.inject({
      method: 'DELETE',
      url: `/api/v1/context/${dropId}`,
      headers: authHeaders(alice.token),
    });
    expect(
      (
        await app.inject({
          method: 'GET',
          url: `/api/v1/context/${dropId}`,
          headers: authHeaders(alice.token),
        })
      ).statusCode,
    ).toBe(404);
    const afterDelete = await app.inject({
      method: 'POST',
      url: `/api/v1/projects/${projectId}/context/query`,
      headers: authHeaders(alice.token),
      payload: { query: 'alpha' },
    });
    expect(
      (
        afterDelete.json() as { evidence: Array<{ evidenceRef: { contextItemId: string } }> }
      ).evidence.some((e) => e.evidenceRef.contextItemId === dropId),
    ).toBe(false);

    // Sticky remove keep share → project evidence gone; share get 404 (workspace get still ACL-scoped)
    await app.inject({
      method: 'DELETE',
      url: `/api/v1/projects/${projectId}/shared-context/${keepShareId}`,
      headers: authHeaders(alice.token),
    });
    expect(
      (
        await app.inject({
          method: 'GET',
          url: `/api/v1/projects/${projectId}/shared-context/${keepShareId}`,
          headers: authHeaders(alice.token),
        })
      ).statusCode,
    ).toBe(404);
    expect(
      (
        (
          await app.inject({
            method: 'POST',
            url: `/api/v1/projects/${projectId}/context/query`,
            headers: authHeaders(alice.token),
            payload: { query: 'alpha' },
          })
        ).json() as { total: number }
      ).total,
    ).toBe(0);

    // Reshare then disconnect → items revoked; getContextItem 404; query empty
    await app.inject({
      method: 'POST',
      url: `/api/v1/projects/${projectId}/shared-context/reshare`,
      headers: authHeaders(alice.token),
      payload: { sourceContextItemId: keepId },
    });
    await app.inject({
      method: 'POST',
      url: `/api/v1/workspaces/${workspaceId}/context/disconnect`,
      headers: authHeaders(credential),
    });
    expect(
      (
        await app.inject({
          method: 'GET',
          url: `/api/v1/context/${keepId}`,
          headers: authHeaders(alice.token),
        })
      ).statusCode,
    ).toBe(404);
    const afterDisconnect = await app.inject({
      method: 'POST',
      url: `/api/v1/projects/${projectId}/context/query`,
      headers: authHeaders(alice.token),
      payload: { query: 'alpha' },
    });
    expect(afterDisconnect.statusCode).toBe(200);
    const empty = afterDisconnect.json() as {
      evidence: unknown[];
      total: number;
      bounds: { completeness: string; candidateCap: number };
    };
    expect(empty.total).toBe(0);
    expect(empty.evidence).toEqual([]);
    expect(empty.bounds.completeness).toBe('bounded_candidate_window');
    expect(empty.bounds.candidateCap).toBe(5000);

    // Empty/no-match still returns bounds (not a global completeness claim)
    const nomatch = await app.inject({
      method: 'POST',
      url: `/api/v1/projects/${projectId}/context/query`,
      headers: authHeaders(alice.token),
      payload: { query: 'zzzznomatch' },
    });
    expect(nomatch.statusCode).toBe(200);
    expect((nomatch.json() as { bounds: { completeness: string } }).bounds.completeness).toBe(
      'bounded_candidate_window',
    );
  }, 180_000);
});
