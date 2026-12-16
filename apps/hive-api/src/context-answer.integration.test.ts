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

describe.runIf(runIntegration)('context answer layer', () => {
  const setup = async () => buildApp({ config: loadApiConfig() });
  let appPromise: ReturnType<typeof setup> | undefined;

  afterAll(async () => {
    if (!appPromise) return;
    await (await appPromise).close();
  });

  it('answers only from an authorized pack and stays uncertain when the pack is empty', async () => {
    appPromise = setup();
    const app = await appPromise;
    const suffix = Date.now();

    const registerA = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/register',
      payload: {
        email: `answer-a-${suffix}@example.com`,
        displayName: 'Answer A',
        password: 'password-answer-a1',
      },
    });
    const alice = registerA.json() as { token: string };
    const registerB = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/register',
      payload: {
        email: `answer-b-${suffix}@example.com`,
        displayName: 'Answer B',
        password: 'password-answer-b1',
      },
    });
    const bob = registerB.json() as { token: string };

    const org = await app.inject({
      method: 'POST',
      url: '/api/v1/organizations',
      headers: authHeaders(alice.token),
      payload: { name: `Answer Org ${suffix}` },
    });
    const organizationId = (org.json() as { organization: { id: string } }).organization.id;
    const project = await app.inject({
      method: 'POST',
      url: `/api/v1/organizations/${organizationId}/projects`,
      headers: authHeaders(alice.token),
      payload: { name: `Answer Project ${suffix}` },
    });
    const projectId = (project.json() as { project: { id: string } }).project.id;

    const bobOrg = await app.inject({
      method: 'POST',
      url: '/api/v1/organizations',
      headers: authHeaders(bob.token),
      payload: { name: `Answer Bob Org ${suffix}` },
    });
    const bobOrgId = (bobOrg.json() as { organization: { id: string } }).organization.id;
    const bobProject = await app.inject({
      method: 'POST',
      url: `/api/v1/organizations/${bobOrgId}/projects`,
      headers: authHeaders(bob.token),
      payload: { name: `Answer Bob Project ${suffix}` },
    });
    const bobProjectId = (bobProject.json() as { project: { id: string } }).project.id;

    const wsCreate = await app.inject({
      method: 'POST',
      url: `/api/v1/projects/${projectId}/workspaces`,
      headers: authHeaders(alice.token),
      payload: { name: `Answer WS ${suffix}` },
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
      contentHash: 'answer-hash-alpha-0001',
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

    const answered = await app.inject({
      method: 'POST',
      url: `/api/v1/projects/${projectId}/context/answer`,
      headers: authHeaders(alice.token),
      payload: {
        question: 'Where is the alpha body?',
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
    expect(answered.statusCode).toBe(200);
    const body = answered.json() as {
      schemaVersion: string;
      status: string;
      answer: string;
      claims: Array<{ status: string; contextItemId?: string; text: string }>;
    };
    expect(body.schemaVersion).toBe('context_answer.v1');
    expect(body.status).toBe('no_model_configured');
    expect(body.answer).toContain('alpha body');
    expect(body.claims[0]?.contextItemId).toBe(evidence.evidenceRef.contextItemId);

    expect(
      (
        await app.inject({
          method: 'POST',
          url: `/api/v1/projects/${projectId}/context/answer`,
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
      url: `/api/v1/projects/${bobProjectId}/context/answer`,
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
    const stolenBody = stolen.json() as { status: string; answer: string; claims: unknown[] };
    expect(stolenBody.status).toBe('uncertain');
    expect(stolenBody.claims).toEqual([]);
    expect(stolenBody.answer).not.toContain('alpha body');

    await app.inject({
      method: 'DELETE',
      url: `/api/v1/projects/${projectId}/shared-context/${evidence.evidenceRef.shareId}`,
      headers: authHeaders(alice.token),
    });
    const afterSticky = await app.inject({
      method: 'POST',
      url: `/api/v1/projects/${projectId}/context/answer`,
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
    const stickyBody = afterSticky.json() as { status: string; answer: string };
    expect(stickyBody.status).toBe('uncertain');
    expect(stickyBody.answer).not.toContain('alpha body');
  }, 180_000);
});
