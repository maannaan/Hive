import { afterAll, describe, expect, it } from 'vitest';
import { loadApiConfig } from '@hive/config';
import { buildApp } from './app.js';

const runIntegration = process.env.HIVE_INTEGRATION === '1';

function authHeaders(token: string) {
  return { authorization: `Bearer ${token}` };
}

describe.runIf(runIntegration)('account export and deletion', () => {
  const setup = async () => buildApp({ config: loadApiConfig() });
  let appPromise: ReturnType<typeof setup> | undefined;

  afterAll(async () => {
    if (!appPromise) return;
    await (await appPromise).close();
  });

  it('exports caller data, denies a second user with 403, and prevents login after deletion while preserving projects', async () => {
    appPromise = setup();
    const app = await appPromise;
    const suffix = Date.now();

    const aliceEmail = `acct-alice-${suffix}@example.com`;
    const alicePassword = 'password-acct-alice1';
    const regAlice = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/register',
      payload: {
        email: aliceEmail,
        displayName: 'Account Alice',
        password: alicePassword,
      },
    });
    expect(regAlice.statusCode).toBe(201);
    const alice = regAlice.json() as { user: { id: string }; token: string };

    const regBob = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/register',
      payload: {
        email: `acct-bob-${suffix}@example.com`,
        displayName: 'Account Bob',
        password: 'password-acct-bob1',
      },
    });
    expect(regBob.statusCode).toBe(201);
    const bob = regBob.json() as { user: { id: string }; token: string };

    const orgRes = await app.inject({
      method: 'POST',
      url: '/api/v1/organizations',
      headers: authHeaders(alice.token),
      payload: { name: `Acct Org ${suffix}` },
    });
    expect(orgRes.statusCode).toBe(201);
    const orgId = (orgRes.json() as { organization: { id: string } }).organization.id;

    const projRes = await app.inject({
      method: 'POST',
      url: `/api/v1/organizations/${orgId}/projects`,
      headers: authHeaders(alice.token),
      payload: { name: `Acct Proj ${suffix}` },
    });
    expect(projRes.statusCode).toBe(201);
    const projectId = (projRes.json() as { project: { id: string } }).project.id;

    // Invite Bob to the project so Bob is a project member.
    const inviteRes = await app.inject({
      method: 'POST',
      url: `/api/v1/projects/${projectId}/invitations`,
      headers: authHeaders(alice.token),
      payload: { email: `acct-bob-${suffix}@example.com` },
    });
    expect(inviteRes.statusCode).toBe(201);
    const invitationId = (inviteRes.json() as { invitation: { id: string } }).invitation.id;
    expect(invitationId).toBeTruthy();

    const acceptRes = await app.inject({
      method: 'POST',
      url: `/api/v1/invitations/${invitationId}/accept`,
      headers: authHeaders(bob.token),
    });
    expect(acceptRes.statusCode).toBe(200);

    // Alice creates a shared work item in the project before deleting her account.
    const workItemRes = await app.inject({
      method: 'POST',
      url: `/api/v1/projects/${projectId}/work-items`,
      headers: authHeaders(alice.token),
      payload: { title: 'Shared beta checklist', details: 'Must survive owner deletion' },
    });
    expect(workItemRes.statusCode).toBe(201);
    const workItemId = (workItemRes.json() as { workItem: { id: string } }).workItem.id;

    // Caller's export includes profile, memberships, and owned projects.
    const exportRes = await app.inject({
      method: 'GET',
      url: '/api/v1/me/export',
      headers: authHeaders(alice.token),
    });
    expect(exportRes.statusCode).toBe(200);
    const exported = exportRes.json() as {
      user: { id: string; email: string };
      memberships: { organizations: Array<{ organizationId: string }> };
      ownedProjects: Array<{ id: string }>;
    };
    expect(exported.user.id).toBe(alice.user.id);
    expect(exported.user.email).toBe(aliceEmail);
    expect(exported.memberships.organizations.some((m) => m.organizationId === orgId)).toBe(true);
    expect(exported.ownedProjects.some((p) => p.id === projectId)).toBe(true);

    // Second user (non-member of an isolated project) receives 403.
    const isolatedProj = await app.inject({
      method: 'POST',
      url: `/api/v1/organizations/${orgId}/projects`,
      headers: authHeaders(alice.token),
      payload: { name: `Isolated Proj ${suffix}` },
    });
    const isolatedId = (isolatedProj.json() as { project: { id: string } }).project.id;
    const forbiddenRes = await app.inject({
      method: 'GET',
      url: `/api/v1/projects/${isolatedId}/shared-context`,
      headers: authHeaders(bob.token),
    });
    expect(forbiddenRes.statusCode).toBe(403);

    // Alice deletes her account.
    const delRes = await app.inject({
      method: 'DELETE',
      url: '/api/v1/me',
      headers: authHeaders(alice.token),
    });
    expect(delRes.statusCode).toBe(200);
    expect((delRes.json() as { deleted: boolean; userId: string }).deleted).toBe(true);

    // Old bearer token is rejected.
    const meAfter = await app.inject({
      method: 'GET',
      url: '/api/v1/me',
      headers: authHeaders(alice.token),
    });
    expect(meAfter.statusCode).toBe(401);

    // Login fails after deletion.
    const loginAfter = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/login',
      payload: { email: aliceEmail, password: alicePassword },
    });
    expect(loginAfter.statusCode).toBe(401);

    // Another member's project and shared work item are preserved.
    const bobShared = await app.inject({
      method: 'GET',
      url: `/api/v1/projects/${projectId}/shared-context`,
      headers: authHeaders(bob.token),
    });
    expect(bobShared.statusCode).toBe(200);

    const bobWorkItems = await app.inject({
      method: 'GET',
      url: `/api/v1/projects/${projectId}/work-items`,
      headers: authHeaders(bob.token),
    });
    expect(bobWorkItems.statusCode).toBe(200);
    const items = (
      bobWorkItems.json() as { workItems: Array<{ id: string; ownerUserId: string | null }> }
    ).workItems;
    expect(items.some((item) => item.id === workItemId && item.ownerUserId === null)).toBe(true);
  }, 60_000);
});
