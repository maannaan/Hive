import { afterAll, describe, expect, it } from 'vitest';
import { eq } from 'drizzle-orm';
import { loadApiConfig } from '@hive/config';
import { actionApprovals } from '@hive/database';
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
    itemType: 'document';
    relativePath: string;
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
      connectorVersion: '0.7.0',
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
      connectorVersion: '0.7.0',
      items: [item],
      deletionManifest: [],
    },
  });
  expect(sync.statusCode).toBe(200);
}

describe.runIf(runIntegration)('context plan layer', () => {
  const setup = async () => buildApp({ config: loadApiConfig() });
  let appPromise: ReturnType<typeof setup> | undefined;

  afterAll(async () => {
    if (!appPromise) return;
    await (await appPromise).close();
  });

  it('proposes a pack-bounded plan and writes one approved draft summary', async () => {
    appPromise = setup();
    const app = await appPromise;
    const suffix = Date.now();

    const registerA = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/register',
      payload: {
        email: `plan-a-${suffix}@example.com`,
        displayName: 'Plan A',
        password: 'password-plan-a1',
      },
    });
    const alice = registerA.json() as { token: string };
    const registerB = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/register',
      payload: {
        email: `plan-b-${suffix}@example.com`,
        displayName: 'Plan B',
        password: 'password-plan-b1',
      },
    });
    const bob = registerB.json() as { token: string };

    const org = await app.inject({
      method: 'POST',
      url: '/api/v1/organizations',
      headers: authHeaders(alice.token),
      payload: { name: `Plan Org ${suffix}` },
    });
    const organizationId = (org.json() as { organization: { id: string } }).organization.id;
    const project = await app.inject({
      method: 'POST',
      url: `/api/v1/organizations/${organizationId}/projects`,
      headers: authHeaders(alice.token),
      payload: { name: `Plan Project ${suffix}` },
    });
    const projectId = (project.json() as { project: { id: string } }).project.id;

    const bobOrg = await app.inject({
      method: 'POST',
      url: '/api/v1/organizations',
      headers: authHeaders(bob.token),
      payload: { name: `Plan Bob Org ${suffix}` },
    });
    const bobOrgId = (bobOrg.json() as { organization: { id: string } }).organization.id;
    const bobProject = await app.inject({
      method: 'POST',
      url: `/api/v1/organizations/${bobOrgId}/projects`,
      headers: authHeaders(bob.token),
      payload: { name: `Plan Bob Project ${suffix}` },
    });
    const bobProjectId = (bobProject.json() as { project: { id: string } }).project.id;

    const wsCreate = await app.inject({
      method: 'POST',
      url: `/api/v1/projects/${projectId}/workspaces`,
      headers: authHeaders(alice.token),
      payload: { name: `Plan WS ${suffix}` },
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
      contentHash: 'plan-hash-alpha-00001',
      contentText: 'alpha body one',
    });

    const query = await app.inject({
      method: 'POST',
      url: `/api/v1/projects/${projectId}/context/query`,
      headers: authHeaders(alice.token),
      payload: { query: 'alpha', limit: 5 },
    });
    const evidence = (
      query.json() as {
        evidence: Array<{
          evidenceRef: { contextItemId: string; shareId?: string };
          provenance: { relativePath: string | null };
        }>;
      }
    ).evidence.find((entry) => entry.provenance.relativePath === 'ops/alpha.md')!;

    const planned = await app.inject({
      method: 'POST',
      url: `/api/v1/projects/${projectId}/context/plan`,
      headers: authHeaders(alice.token),
      payload: {
        question: 'Summarize the alpha body',
        evidence: [
          {
            evidenceRef: {
              contextItemId: evidence.evidenceRef.contextItemId,
              scope: 'project_shared',
              shareId: evidence.evidenceRef.shareId,
            },
          },
        ],
      },
    });
    expect(planned.statusCode).toBe(200);
    const body = planned.json() as {
      id: string;
      schemaVersion: string;
      status: string;
      steps: Array<{ capability: string; contextItemIds: string[] }>;
    };
    expect(body.schemaVersion).toBe('context_plan.v1');
    expect(body.status).toBe('proposed');
    expect(body.steps[0]?.capability).toBe('draft_summary');
    expect(body.steps[0]?.contextItemIds).toEqual([evidence.evidenceRef.contextItemId]);

    const stored = await app.inject({
      method: 'GET',
      url: `/api/v1/projects/${projectId}/plans/${body.id}`,
      headers: authHeaders(alice.token),
    });
    expect(stored.statusCode).toBe(200);
    expect((stored.json() as { id: string }).id).toBe(body.id);

    const approved = await app.inject({
      method: 'POST',
      url: `/api/v1/projects/${projectId}/plans/${body.id}/approvals`,
      headers: authHeaders(alice.token),
      payload: { stepId: 'step-1' },
    });
    expect(approved.statusCode).toBe(200);
    const approval = approved.json() as { approvalId: string; capability: string };
    expect(approval.capability).toBe('draft_summary');

    const drafted = await app.inject({
      method: 'POST',
      url: `/api/v1/projects/${projectId}/plans/${body.id}/drafts`,
      headers: authHeaders(alice.token),
      payload: { approvalId: approval.approvalId },
    });
    expect(drafted.statusCode).toBe(200);
    const draft = drafted.json() as { id: string; status: string; body: string };
    expect(draft.status).toBe('written');
    expect(draft.body).toContain('alpha body one');

    expect(
      (
        await app.inject({
          method: 'POST',
          url: `/api/v1/projects/${projectId}/plans/${body.id}/drafts`,
          headers: authHeaders(alice.token),
          payload: { approvalId: approval.approvalId },
        })
      ).statusCode,
    ).toBe(409);

    const fetched = await app.inject({
      method: 'GET',
      url: `/api/v1/projects/${projectId}/plans/${body.id}/drafts/${draft.id}`,
      headers: authHeaders(alice.token),
    });
    expect(fetched.statusCode).toBe(200);
    expect((fetched.json() as { body: string }).body).toContain('alpha body one');

    // Overlapping draft writes: only one may claim the approval; the other gets 409.
    const raceApproved = await app.inject({
      method: 'POST',
      url: `/api/v1/projects/${projectId}/plans/${body.id}/approvals`,
      headers: authHeaders(alice.token),
      payload: { stepId: 'step-1' },
    });
    expect(raceApproved.statusCode).toBe(200);
    const raceApproval = raceApproved.json() as { approvalId: string };
    const [raceA, raceB] = await Promise.all([
      app.inject({
        method: 'POST',
        url: `/api/v1/projects/${projectId}/plans/${body.id}/drafts`,
        headers: authHeaders(alice.token),
        payload: { approvalId: raceApproval.approvalId },
      }),
      app.inject({
        method: 'POST',
        url: `/api/v1/projects/${projectId}/plans/${body.id}/drafts`,
        headers: authHeaders(alice.token),
        payload: { approvalId: raceApproval.approvalId },
      }),
    ]);
    expect([raceA.statusCode, raceB.statusCode].sort()).toEqual([200, 409]);

    // Revoke an unused approval: requester can revoke, and subsequent draft write is 409.
    const revocableApproved = await app.inject({
      method: 'POST',
      url: `/api/v1/projects/${projectId}/plans/${body.id}/approvals`,
      headers: authHeaders(alice.token),
      payload: { stepId: 'step-1' },
    });
    expect(revocableApproved.statusCode).toBe(200);
    const revocable = revocableApproved.json() as { approvalId: string };
    const revoked = await app.inject({
      method: 'POST',
      url: `/api/v1/projects/${projectId}/plans/${body.id}/approvals/${revocable.approvalId}/revoke`,
      headers: authHeaders(alice.token),
    });
    expect(revoked.statusCode).toBe(200);
    expect((revoked.json() as { revokedAt: string }).revokedAt).toBeTruthy();
    expect(
      (
        await app.inject({
          method: 'POST',
          url: `/api/v1/projects/${projectId}/plans/${body.id}/drafts`,
          headers: authHeaders(alice.token),
          payload: { approvalId: revocable.approvalId },
        })
      ).statusCode,
    ).toBe(409);

    // Revoking an already-used approval returns 409.
    expect(
      (
        await app.inject({
          method: 'POST',
          url: `/api/v1/projects/${projectId}/plans/${body.id}/approvals/${approval.approvalId}/revoke`,
          headers: authHeaders(alice.token),
        })
      ).statusCode,
    ).toBe(409);

    // Non-requester revocation returns 403.
    const nonRequesterApprovalRes = await app.inject({
      method: 'POST',
      url: `/api/v1/projects/${projectId}/plans/${body.id}/approvals`,
      headers: authHeaders(alice.token),
      payload: { stepId: 'step-1' },
    });
    expect(nonRequesterApprovalRes.statusCode).toBe(200);
    const nonRequesterApproval = nonRequesterApprovalRes.json() as {
      approvalId: string;
      expiresAt: string;
    };
    expect(
      (
        await app.inject({
          method: 'POST',
          url: `/api/v1/projects/${projectId}/plans/${body.id}/approvals/${nonRequesterApproval.approvalId}/revoke`,
          headers: authHeaders(bob.token),
        })
      ).statusCode,
    ).toBe(403);

    // Expired approval (past 15-minute TTL) is rejected with 409 against Postgres.
    const ttlMs = new Date(nonRequesterApproval.expiresAt).getTime() - Date.now();
    expect(ttlMs).toBeGreaterThan(14 * 60 * 1000);
    expect(ttlMs).toBeLessThanOrEqual(15 * 60 * 1000 + 5_000);
    await app.database.db
      .update(actionApprovals)
      .set({ expiresAt: new Date(Date.now() - 1_000) })
      .where(eq(actionApprovals.id, nonRequesterApproval.approvalId));
    expect(
      (
        await app.inject({
          method: 'POST',
          url: `/api/v1/projects/${projectId}/plans/${body.id}/drafts`,
          headers: authHeaders(alice.token),
          payload: { approvalId: nonRequesterApproval.approvalId },
        })
      ).statusCode,
    ).toBe(409);

    expect(
      (
        await app.inject({
          method: 'POST',
          url: `/api/v1/projects/${projectId}/plans/${body.id}/approvals`,
          headers: authHeaders(bob.token),
          payload: { stepId: 'step-1' },
        })
      ).statusCode,
    ).toBe(403);

    const issuePlan = await app.inject({
      method: 'POST',
      url: `/api/v1/projects/${projectId}/context/plan`,
      headers: authHeaders(alice.token),
      payload: {
        question: 'Open an issue for the alpha body',
        evidence: [
          {
            evidenceRef: {
              contextItemId: evidence.evidenceRef.contextItemId,
              scope: 'project_shared',
              shareId: evidence.evidenceRef.shareId,
            },
          },
        ],
      },
    });
    expect(issuePlan.statusCode).toBe(200);
    const issueBody = issuePlan.json() as { id: string; steps: Array<{ capability: string }> };
    expect(issueBody.steps[0]?.capability).toBe('draft_issue');
    expect(
      (
        await app.inject({
          method: 'POST',
          url: `/api/v1/projects/${projectId}/plans/${issueBody.id}/approvals`,
          headers: authHeaders(alice.token),
          payload: { stepId: 'step-1' },
        })
      ).statusCode,
    ).toBe(400);

    expect(
      (
        await app.inject({
          method: 'POST',
          url: `/api/v1/projects/${projectId}/context/plan`,
          headers: authHeaders(bob.token),
          payload: {
            question: 'alpha body',
            evidence: [
              {
                evidenceRef: {
                  contextItemId: evidence.evidenceRef.contextItemId,
                  scope: 'project_shared',
                  shareId: evidence.evidenceRef.shareId,
                },
              },
            ],
          },
        })
      ).statusCode,
    ).toBe(403);

    const stolen = await app.inject({
      method: 'POST',
      url: `/api/v1/projects/${bobProjectId}/context/plan`,
      headers: authHeaders(bob.token),
      payload: {
        question: 'alpha body',
        evidence: [
          {
            evidenceRef: {
              contextItemId: evidence.evidenceRef.contextItemId,
              scope: 'project_shared',
              shareId: evidence.evidenceRef.shareId,
            },
          },
        ],
      },
    });
    expect(stolen.statusCode).toBe(200);
    const stolenBody = stolen.json() as { status: string; goal: string; steps: unknown[] };
    expect(stolenBody.status).toBe('uncertain');
    expect(stolenBody.steps).toEqual([]);
    expect(stolenBody.goal).not.toContain('alpha body');

    await app.inject({
      method: 'DELETE',
      url: `/api/v1/projects/${projectId}/shared-context/${evidence.evidenceRef.shareId}`,
      headers: authHeaders(alice.token),
    });
    const afterSticky = await app.inject({
      method: 'POST',
      url: `/api/v1/projects/${projectId}/context/plan`,
      headers: authHeaders(alice.token),
      payload: {
        question: 'alpha body',
        evidence: [
          {
            evidenceRef: {
              contextItemId: evidence.evidenceRef.contextItemId,
              scope: 'project_shared',
              shareId: evidence.evidenceRef.shareId,
            },
          },
        ],
      },
    });
    expect(afterSticky.statusCode).toBe(200);
    const stickyBody = afterSticky.json() as { status: string; goal: string; steps: unknown[] };
    expect(stickyBody.status).toBe('uncertain');
    expect(stickyBody.steps).toEqual([]);
    expect(stickyBody.goal).not.toContain('alpha body');

    const blocked = await app.inject({
      method: 'POST',
      url: `/api/v1/projects/${projectId}/plans/${body.id}/approvals`,
      headers: authHeaders(alice.token),
      payload: { stepId: 'step-1' },
    });
    expect(blocked.statusCode).toBe(409);
  }, 180_000);
});
