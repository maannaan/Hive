import { afterAll, describe, expect, it } from 'vitest';
import { loadApiConfig } from '@hive/config';
import { buildApp } from './app.js';

const runIntegration = process.env.HIVE_INTEGRATION === '1';

function authHeaders(token: string) {
  return { authorization: `Bearer ${token}` };
}

describe.runIf(runIntegration)('project invitations and handoff', () => {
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

  it('lets an invited member see only the invited project', async () => {
    appPromise = setup();
    const app = await appPromise;
    const suffix = Date.now();

    const register = async (name: string) => {
      const response = await app.inject({
        method: 'POST',
        url: '/api/v1/auth/register',
        payload: {
          email: `${name}-${suffix}@example.com`,
          displayName: name,
          password: `password-${name}-1`,
        },
      });
      expect(response.statusCode).toBe(201);
      return response.json() as { token: string; user: { id: string; email: string } };
    };

    const alice = await register('alice');
    const bob = await register('bob');
    const carol = await register('carol');

    const org = await app.inject({
      method: 'POST',
      url: '/api/v1/organizations',
      headers: authHeaders(alice.token),
      payload: { name: `Org ${suffix}` },
    });
    expect(org.statusCode).toBe(201);
    const organizationId = (org.json() as { organization: { id: string } }).organization.id;

    const createProject = async (name: string) => {
      const response = await app.inject({
        method: 'POST',
        url: `/api/v1/organizations/${organizationId}/projects`,
        headers: authHeaders(alice.token),
        payload: { name },
      });
      expect(response.statusCode).toBe(201);
      return (response.json() as { project: { id: string } }).project.id;
    };

    const projectA = await createProject(`Alpha ${suffix}`);
    const projectB = await createProject(`Beta ${suffix}`);

    expect(
      (
        await app.inject({
          method: 'GET',
          url: `/api/v1/projects/${projectA}/work-items`,
          headers: authHeaders(bob.token),
        })
      ).statusCode,
    ).toBe(403);

    const invited = await app.inject({
      method: 'POST',
      url: `/api/v1/projects/${projectA}/invitations`,
      headers: authHeaders(alice.token),
      payload: { email: bob.user.email },
    });
    expect(invited.statusCode).toBe(201);
    const invitationId = (invited.json() as { invitation: { id: string } }).invitation.id;

    expect(
      (
        await app.inject({
          method: 'POST',
          url: `/api/v1/projects/${projectA}/invitations`,
          headers: authHeaders(alice.token),
          payload: { email: `missing-${suffix}@example.com` },
        })
      ).statusCode,
    ).toBe(404);

    const mine = await app.inject({
      method: 'GET',
      url: '/api/v1/invitations',
      headers: authHeaders(bob.token),
    });
    expect(mine.statusCode).toBe(200);
    expect(
      (mine.json() as { invitations: Array<{ id: string }> }).invitations.map((item) => item.id),
    ).toContain(invitationId);

    const accepted = await app.inject({
      method: 'POST',
      url: `/api/v1/invitations/${invitationId}/accept`,
      headers: authHeaders(bob.token),
    });
    expect(accepted.statusCode).toBe(200);

    const bobProjects = await app.inject({
      method: 'GET',
      url: `/api/v1/organizations/${organizationId}/projects`,
      headers: authHeaders(bob.token),
    });
    expect(bobProjects.statusCode).toBe(200);
    const visible = (bobProjects.json() as { projects: Array<{ id: string }> }).projects.map(
      (project) => project.id,
    );
    expect(visible).toEqual([projectA]);

    const aliceProjects = await app.inject({
      method: 'GET',
      url: `/api/v1/organizations/${organizationId}/projects`,
      headers: authHeaders(alice.token),
    });
    const aliceVisible = (aliceProjects.json() as { projects: Array<{ id: string }> }).projects.map(
      (project) => project.id,
    );
    expect(aliceVisible).toEqual(expect.arrayContaining([projectA, projectB]));

    expect(
      (
        await app.inject({
          method: 'GET',
          url: `/api/v1/projects/${projectB}/work-items`,
          headers: authHeaders(bob.token),
        })
      ).statusCode,
    ).toBe(403);
    expect(
      (
        await app.inject({
          method: 'GET',
          url: `/api/v1/projects/${projectA}/work-items`,
          headers: authHeaders(carol.token),
        })
      ).statusCode,
    ).toBe(403);

    const created = await app.inject({
      method: 'POST',
      url: `/api/v1/projects/${projectA}/work-items`,
      headers: authHeaders(bob.token),
      payload: { title: 'Write the notes', details: 'secret handoff notes' },
    });
    expect(created.statusCode).toBe(201);
    const workItemId = (created.json() as { workItem: { id: string; ownerUserId: string } })
      .workItem.id;
    expect((created.json() as { workItem: { ownerUserId: string } }).workItem.ownerUserId).toBe(
      bob.user.id,
    );

    expect(
      (
        await app.inject({
          method: 'POST',
          url: `/api/v1/projects/${projectA}/work-items/${workItemId}/handoff`,
          headers: authHeaders(bob.token),
          payload: { email: carol.user.email },
        })
      ).statusCode,
    ).toBe(403);

    const handed = await app.inject({
      method: 'POST',
      url: `/api/v1/projects/${projectA}/work-items/${workItemId}/handoff`,
      headers: authHeaders(bob.token),
      payload: { email: alice.user.email },
    });
    expect(handed.statusCode).toBe(200);
    expect((handed.json() as { workItem: { ownerUserId: string } }).workItem.ownerUserId).toBe(
      alice.user.id,
    );

    const bobActivity = await app.inject({
      method: 'GET',
      url: '/api/v1/activity',
      headers: authHeaders(bob.token),
    });
    expect(bobActivity.statusCode).toBe(200);
    const bobEvents = bobActivity.json() as {
      events: Array<{ projectId: string | null; action: string }>;
    };
    expect(bobEvents.events.some((event) => event.action === 'work_item.handed_off')).toBe(true);
    expect(bobEvents.events.some((event) => event.projectId === projectB)).toBe(false);
    expect(JSON.stringify(bobEvents)).not.toContain('secret handoff notes');

    const projectActivity = await app.inject({
      method: 'GET',
      url: `/api/v1/projects/${projectB}/activity`,
      headers: authHeaders(bob.token),
    });
    expect(projectActivity.statusCode).toBe(403);
  }, 60_000);
});
