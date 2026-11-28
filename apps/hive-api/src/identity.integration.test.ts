import { afterAll, describe, expect, it } from 'vitest';
import { and, eq, isNull } from 'drizzle-orm';
import { loadApiConfig } from '@hive/config';
import { auditEvents, workspaceEnrollmentCodes } from '@hive/database';
import { buildApp } from './app.js';

const runIntegration = process.env.HIVE_INTEGRATION === '1';

function authHeaders(token: string) {
  return { authorization: `Bearer ${token}` };
}

describe.runIf(runIntegration)('identity and workspace authorization', () => {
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

  it('enforces ownership, enrollment rules, and audit events', async () => {
    appPromise = setup();
    const app = await appPromise;
    const suffix = Date.now();

    const registerA = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/register',
      payload: {
        email: `alice-${suffix}@example.com`,
        displayName: 'Alice',
        password: 'password-alice-1',
      },
    });
    expect(registerA.statusCode).toBe(201);
    const alice = registerA.json() as { token: string; user: { id: string } };

    const registerB = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/register',
      payload: {
        email: `bob-${suffix}@example.com`,
        displayName: 'Bob',
        password: 'password-bob-123',
      },
    });
    expect(registerB.statusCode).toBe(201);
    const bob = registerB.json() as { token: string };

    const org = await app.inject({
      method: 'POST',
      url: '/api/v1/organizations',
      headers: authHeaders(alice.token),
      payload: { name: `Org ${suffix}` },
    });
    expect(org.statusCode).toBe(201);
    const organizationId = (org.json() as { organization: { id: string } }).organization.id;

    const deniedOrg = await app.inject({
      method: 'GET',
      url: `/api/v1/organizations/${organizationId}/projects`,
      headers: authHeaders(bob.token),
    });
    expect(deniedOrg.statusCode).toBe(403);

    const project = await app.inject({
      method: 'POST',
      url: `/api/v1/organizations/${organizationId}/projects`,
      headers: authHeaders(alice.token),
      payload: { name: `Project ${suffix}` },
    });
    expect(project.statusCode).toBe(201);
    const projectId = (project.json() as { project: { id: string } }).project.id;

    const workspaceCreate = await app.inject({
      method: 'POST',
      url: `/api/v1/projects/${projectId}/workspaces`,
      headers: authHeaders(alice.token),
      payload: { name: `Workspace ${suffix}` },
    });
    expect(workspaceCreate.statusCode).toBe(201);
    const created = workspaceCreate.json() as {
      workspace: {
        id: string;
        status: string;
        permissions: { shareContext: boolean; shareFiles: boolean };
      };
      enrollmentCode: string;
    };
    expect(created.workspace.status).toBe('pending_enrollment');
    expect(created.workspace.permissions.shareContext).toBe(false);
    expect(created.workspace.permissions.shareFiles).toBe(false);

    const deniedWorkspace = await app.inject({
      method: 'GET',
      url: `/api/v1/workspaces/${created.workspace.id}`,
      headers: authHeaders(bob.token),
    });
    expect(deniedWorkspace.statusCode).toBe(403);

    const enroll1 = await app.inject({
      method: 'POST',
      url: '/api/v1/workspaces/enroll',
      payload: { enrollmentCode: created.enrollmentCode },
    });
    expect(enroll1.statusCode).toBe(200);
    const enrolled = enroll1.json() as {
      credential: string;
      workspace: { status: string };
    };
    expect(enrolled.workspace.status).toBe('active');

    const enrollReuse = await app.inject({
      method: 'POST',
      url: '/api/v1/workspaces/enroll',
      payload: { enrollmentCode: created.enrollmentCode },
    });
    expect(enrollReuse.statusCode).toBe(409);

    const heartbeat = await app.inject({
      method: 'POST',
      url: `/api/v1/workspaces/${created.workspace.id}/heartbeat`,
      headers: authHeaders(enrolled.credential),
    });
    expect(heartbeat.statusCode).toBe(200);

    const otherProject = await app.inject({
      method: 'POST',
      url: `/api/v1/organizations/${organizationId}/projects`,
      headers: authHeaders(alice.token),
      payload: { name: `Other ${suffix}` },
    });
    const otherProjectId = (otherProject.json() as { project: { id: string } }).project.id;
    const otherWorkspace = await app.inject({
      method: 'POST',
      url: `/api/v1/projects/${otherProjectId}/workspaces`,
      headers: authHeaders(alice.token),
      payload: { name: `Other WS ${suffix}` },
    });
    const otherId = (otherWorkspace.json() as { workspace: { id: string } }).workspace.id;

    const crossHeartbeat = await app.inject({
      method: 'POST',
      url: `/api/v1/workspaces/${otherId}/heartbeat`,
      headers: authHeaders(enrolled.credential),
    });
    expect(crossHeartbeat.statusCode).toBe(403);

    const revoke = await app.inject({
      method: 'POST',
      url: `/api/v1/workspaces/${created.workspace.id}/revoke`,
      headers: authHeaders(alice.token),
    });
    expect(revoke.statusCode).toBe(200);
    expect((revoke.json() as { workspace: { status: string } }).workspace.status).toBe('revoked');

    const revokedHeartbeat = await app.inject({
      method: 'POST',
      url: `/api/v1/workspaces/${created.workspace.id}/heartbeat`,
      headers: authHeaders(enrolled.credential),
    });
    expect(revokedHeartbeat.statusCode).toBe(401);

    const pending = await app.inject({
      method: 'POST',
      url: `/api/v1/projects/${projectId}/workspaces`,
      headers: authHeaders(alice.token),
      payload: { name: `Pending ${suffix}` },
    });
    const pendingBody = pending.json() as {
      workspace: { id: string };
      enrollmentCode: string;
    };

    await app.database.db
      .update(workspaceEnrollmentCodes)
      .set({ expiresAt: new Date(Date.now() - 60_000) })
      .where(
        and(
          eq(workspaceEnrollmentCodes.workspaceId, pendingBody.workspace.id),
          isNull(workspaceEnrollmentCodes.usedAt),
        ),
      );

    const expired = await app.inject({
      method: 'POST',
      url: '/api/v1/workspaces/enroll',
      payload: { enrollmentCode: pendingBody.enrollmentCode },
    });
    expect(expired.statusCode).toBe(401);

    const audits = await app.database.db
      .select()
      .from(auditEvents)
      .where(eq(auditEvents.actorUserId, alice.user.id));
    const actions = audits.map((event) => event.action);
    expect(actions).toContain('organization.created');
    expect(actions).toContain('project.created');
    expect(actions).toContain('workspace.registered');
    expect(actions).toContain('workspace.revoked');
  }, 60_000);
});
