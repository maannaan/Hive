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
      connectorVersion: '0.4.0',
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
      connectorVersion: '0.4.0',
      items: [item],
      deletionManifest: [],
    },
  });
  expect(sync.statusCode).toBe(200);
}

describe.runIf(runIntegration)('deterministic lexical retrieval', () => {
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

  it('enforces authz, lifecycle, ranking, pagination, and query safety', async () => {
    appPromise = setup();
    const app = await appPromise;
    const suffix = Date.now();

    const registerA = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/register',
      payload: {
        email: `search-a-${suffix}@example.com`,
        displayName: 'Search A',
        password: 'password-search-a1',
      },
    });
    const alice = registerA.json() as { token: string };

    const registerB = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/register',
      payload: {
        email: `search-b-${suffix}@example.com`,
        displayName: 'Search B',
        password: 'password-search-b1',
      },
    });
    const bob = registerB.json() as { token: string };

    const org = await app.inject({
      method: 'POST',
      url: '/api/v1/organizations',
      headers: authHeaders(alice.token),
      payload: { name: `Search Org ${suffix}` },
    });
    const organizationId = (org.json() as { organization: { id: string } }).organization.id;

    const project = await app.inject({
      method: 'POST',
      url: `/api/v1/organizations/${organizationId}/projects`,
      headers: authHeaders(alice.token),
      payload: { name: `Search Project ${suffix}` },
    });
    const projectId = (project.json() as { project: { id: string } }).project.id;

    const otherOrg = await app.inject({
      method: 'POST',
      url: '/api/v1/organizations',
      headers: authHeaders(bob.token),
      payload: { name: `Other Search Org ${suffix}` },
    });
    const otherOrgId = (otherOrg.json() as { organization: { id: string } }).organization.id;
    const otherProject = await app.inject({
      method: 'POST',
      url: `/api/v1/organizations/${otherOrgId}/projects`,
      headers: authHeaders(bob.token),
      payload: { name: `Other Search Project ${suffix}` },
    });
    const otherProjectId = (otherProject.json() as { project: { id: string } }).project.id;

    const wsShared = await app.inject({
      method: 'POST',
      url: `/api/v1/projects/${projectId}/workspaces`,
      headers: authHeaders(alice.token),
      payload: { name: `Shared WS ${suffix}` },
    });
    const sharedCreated = wsShared.json() as {
      workspace: { id: string };
      enrollmentCode: string;
    };
    const sharedEnroll = await app.inject({
      method: 'POST',
      url: '/api/v1/workspaces/enroll',
      payload: { enrollmentCode: sharedCreated.enrollmentCode },
    });
    const sharedCred = (sharedEnroll.json() as { credential: string }).credential;
    const sharedWsId = sharedCreated.workspace.id;

    const wsPrivate = await app.inject({
      method: 'POST',
      url: `/api/v1/projects/${projectId}/workspaces`,
      headers: authHeaders(alice.token),
      payload: { name: `Private WS ${suffix}` },
    });
    const privateCreated = wsPrivate.json() as {
      workspace: { id: string };
      enrollmentCode: string;
    };
    const privateEnroll = await app.inject({
      method: 'POST',
      url: '/api/v1/workspaces/enroll',
      payload: { enrollmentCode: privateCreated.enrollmentCode },
    });
    const privateCred = (privateEnroll.json() as { credential: string }).credential;
    const privateWsId = privateCreated.workspace.id;

    await app.inject({
      method: 'PATCH',
      url: `/api/v1/workspaces/${sharedWsId}/permissions`,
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
      url: `/api/v1/workspaces/${privateWsId}/permissions`,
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

    await syncOneItem(app, sharedCred, sharedWsId, {
      itemType: 'document',
      relativePath: 'docs/alpha-plan.md',
      contentHash: 'search-hash-alpha-0001',
      contentText: 'alpha plan details about hive lexical retrieval',
    });
    await syncOneItem(app, sharedCred, sharedWsId, {
      itemType: 'document',
      relativePath: 'notes/beta.md',
      contentHash: 'search-hash-beta-0001',
      contentText: 'beta mentions alpha once',
    });
    await syncOneItem(app, privateCred, privateWsId, {
      itemType: 'document',
      relativePath: 'secret/alpha-private.md',
      contentHash: 'search-hash-private-0001',
      contentText: 'alpha private workspace content',
    });

    // Unauthenticated rejected
    const unauth = await app.inject({
      method: 'GET',
      url: `/api/v1/projects/${projectId}/context/search?q=alpha`,
    });
    expect(unauth.statusCode).toBe(401);

    // Authenticated project search succeeds; private workspace item excluded
    const search = await app.inject({
      method: 'GET',
      url: `/api/v1/projects/${projectId}/context/search?q=alpha&limit=20&offset=0`,
      headers: authHeaders(alice.token),
    });
    expect(search.statusCode).toBe(200);
    const body = search.json() as {
      total: number;
      results: Array<{
        contextItemId: string;
        relativePath: string | null;
        sourceWorkspaceId: string;
        sourceWorkspaceName: string;
        score: number;
        matchReasons: string[];
        corpus: string;
        contentHash: string;
      }>;
      normalizedQuery: string;
      limit: number;
      offset: number;
    };
    expect(body.normalizedQuery).toBe('alpha');
    expect(body.results.every((r) => r.sourceWorkspaceId === sharedWsId)).toBe(true);
    expect(body.results.every((r) => r.corpus === 'project_shared')).toBe(true);
    expect(body.results.some((r) => r.relativePath === 'secret/alpha-private.md')).toBe(false);
    expect(body.results.some((r) => r.relativePath === 'docs/alpha-plan.md')).toBe(true);
    expect(body.results[0]?.relativePath).toBe('docs/alpha-plan.md');
    expect(body.results[0]?.score).toBeGreaterThan(body.results[1]?.score ?? 0);
    expect(body.results[0]?.sourceWorkspaceName).toContain('Shared WS');
    expect(body.results[0]?.matchReasons.length).toBeGreaterThan(0);

    // Deterministic ranking / stable tie-break across identical requests
    const searchAgain = await app.inject({
      method: 'GET',
      url: `/api/v1/projects/${projectId}/context/search?q=alpha`,
      headers: authHeaders(alice.token),
    });
    expect(
      (
        searchAgain.json() as { results: Array<{ contextItemId: string; score: number }> }
      ).results.map((r) => ({ contextItemId: r.contextItemId, score: r.score })),
    ).toEqual(body.results.map((r) => ({ contextItemId: r.contextItemId, score: r.score })));

    // Workspace isolation / cross-org denial
    const crossOrg = await app.inject({
      method: 'GET',
      url: `/api/v1/projects/${projectId}/context/search?q=alpha`,
      headers: authHeaders(bob.token),
    });
    expect(crossOrg.statusCode).toBe(403);

    const bobOwn = await app.inject({
      method: 'GET',
      url: `/api/v1/projects/${otherProjectId}/context/search?q=alpha`,
      headers: authHeaders(bob.token),
    });
    expect(bobOwn.statusCode).toBe(200);
    expect((bobOwn.json() as { total: number }).total).toBe(0);

    // Workspace-local search finds private item for workspace accessor
    const localSearch = await app.inject({
      method: 'GET',
      url: `/api/v1/workspaces/${privateWsId}/context/search?q=alpha`,
      headers: authHeaders(alice.token),
    });
    expect(localSearch.statusCode).toBe(200);
    const localBody = localSearch.json() as {
      results: Array<{ relativePath: string | null; corpus: string }>;
    };
    expect(localBody.results.some((r) => r.relativePath === 'secret/alpha-private.md')).toBe(true);
    expect(localBody.results.every((r) => r.corpus === 'workspace_local')).toBe(true);

    const bobLocal = await app.inject({
      method: 'GET',
      url: `/api/v1/workspaces/${privateWsId}/context/search?q=alpha`,
      headers: authHeaders(bob.token),
    });
    expect(bobLocal.statusCode).toBe(403);

    // Pagination
    const page = await app.inject({
      method: 'GET',
      url: `/api/v1/projects/${projectId}/context/search?q=alpha&limit=1&offset=0`,
      headers: authHeaders(alice.token),
    });
    expect(page.statusCode).toBe(200);
    const pageBody = page.json() as { total: number; results: unknown[]; limit: number };
    expect(pageBody.limit).toBe(1);
    expect(pageBody.results).toHaveLength(1);
    expect(pageBody.total).toBeGreaterThanOrEqual(2);
    const page2 = await app.inject({
      method: 'GET',
      url: `/api/v1/projects/${projectId}/context/search?q=alpha&limit=1&offset=1`,
      headers: authHeaders(alice.token),
    });
    expect((page2.json() as { results: unknown[] }).results).toHaveLength(1);
    expect(
      (page2.json() as { results: Array<{ contextItemId: string }> }).results[0]?.contextItemId,
    ).not.toBe((pageBody.results[0] as { contextItemId: string }).contextItemId);

    // Empty result
    const empty = await app.inject({
      method: 'GET',
      url: `/api/v1/projects/${projectId}/context/search?q=zzzznotfound`,
      headers: authHeaders(alice.token),
    });
    expect(empty.statusCode).toBe(200);
    expect((empty.json() as { total: number; results: unknown[] }).total).toBe(0);

    // Query validation
    const blank = await app.inject({
      method: 'GET',
      url: `/api/v1/projects/${projectId}/context/search?q=%20%20`,
      headers: authHeaders(alice.token),
    });
    expect(blank.statusCode).toBe(400);

    const tooLong = await app.inject({
      method: 'GET',
      url: `/api/v1/projects/${projectId}/context/search?q=${'a'.repeat(201)}`,
      headers: authHeaders(alice.token),
    });
    expect(tooLong.statusCode).toBe(400);

    // SQL injection attempt handled safely (no 500; empty or validation)
    const injection = await app.inject({
      method: 'GET',
      url: `/api/v1/projects/${projectId}/context/search?q=${encodeURIComponent("'; DROP TABLE users; --")}`,
      headers: authHeaders(alice.token),
    });
    expect([200, 400]).toContain(injection.statusCode);
    if (injection.statusCode === 200) {
      expect((injection.json() as { results: unknown[] }).results).toEqual([]);
    }

    // Sticky user removal excludes from search; survives refresh
    const list = await app.inject({
      method: 'GET',
      url: `/api/v1/projects/${projectId}/shared-context`,
      headers: authHeaders(alice.token),
    });
    const share = (
      list.json() as { items: Array<{ id: string; relativePath: string | null }> }
    ).items.find((i) => i.relativePath === 'docs/alpha-plan.md');
    expect(share).toBeTruthy();
    const remove = await app.inject({
      method: 'DELETE',
      url: `/api/v1/projects/${projectId}/shared-context/${share!.id}`,
      headers: authHeaders(alice.token),
    });
    expect(remove.statusCode).toBe(200);

    await syncOneItem(app, sharedCred, sharedWsId, {
      itemType: 'document',
      relativePath: 'docs/alpha-plan.md',
      contentHash: 'search-hash-alpha-0002',
      contentText: 'alpha plan details refreshed',
    });

    const afterRemove = await app.inject({
      method: 'GET',
      url: `/api/v1/projects/${projectId}/context/search?q=alpha`,
      headers: authHeaders(alice.token),
    });
    expect(afterRemove.statusCode).toBe(200);
    const afterRemoveBody = afterRemove.json() as {
      results: Array<{ relativePath: string | null }>;
    };
    expect(afterRemoveBody.results.some((r) => r.relativePath === 'docs/alpha-plan.md')).toBe(
      false,
    );

    // Disconnect excludes source
    await app.inject({
      method: 'POST',
      url: `/api/v1/workspaces/${sharedWsId}/context/disconnect`,
      headers: authHeaders(sharedCred),
    });
    const afterDisconnect = await app.inject({
      method: 'GET',
      url: `/api/v1/projects/${projectId}/context/search?q=beta`,
      headers: authHeaders(alice.token),
    });
    expect((afterDisconnect.json() as { total: number }).total).toBe(0);

    // Workspace-local search on disconnected workspace returns empty
    const localAfterDisconnect = await app.inject({
      method: 'GET',
      url: `/api/v1/workspaces/${sharedWsId}/context/search?q=beta`,
      headers: authHeaders(alice.token),
    });
    expect(localAfterDisconnect.statusCode).toBe(200);
    expect((localAfterDisconnect.json() as { total: number }).total).toBe(0);
  }, 180_000);

  it('excludes revoked workspace and deleted items from search', async () => {
    appPromise = setup();
    const app = await appPromise;
    const suffix = Date.now() + 11;

    const register = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/register',
      payload: {
        email: `search-c-${suffix}@example.com`,
        displayName: 'Search C',
        password: 'password-search-c1',
      },
    });
    const user = register.json() as { token: string };
    const org = await app.inject({
      method: 'POST',
      url: '/api/v1/organizations',
      headers: authHeaders(user.token),
      payload: { name: `Search Org C ${suffix}` },
    });
    const organizationId = (org.json() as { organization: { id: string } }).organization.id;
    const project = await app.inject({
      method: 'POST',
      url: `/api/v1/organizations/${organizationId}/projects`,
      headers: authHeaders(user.token),
      payload: { name: `Search Project C ${suffix}` },
    });
    const projectId = (project.json() as { project: { id: string } }).project.id;
    const wsCreate = await app.inject({
      method: 'POST',
      url: `/api/v1/projects/${projectId}/workspaces`,
      headers: authHeaders(user.token),
      payload: { name: `Revoke WS ${suffix}` },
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

    await syncOneItem(app, credential, workspaceId, {
      itemType: 'document',
      relativePath: 'keep.md',
      contentHash: 'search-hash-keep-0001',
      contentText: 'gamma keep content',
    });
    await syncOneItem(app, credential, workspaceId, {
      itemType: 'document',
      relativePath: 'drop.md',
      contentHash: 'search-hash-drop-0001',
      contentText: 'gamma drop content',
    });

    const listed = await app.inject({
      method: 'GET',
      url: `/api/v1/workspaces/${workspaceId}/context`,
      headers: authHeaders(user.token),
    });
    const dropItem = (
      listed.json() as { items: Array<{ id: string; relativePath: string | null }> }
    ).items.find((i) => i.relativePath === 'drop.md');
    expect(dropItem).toBeTruthy();

    await app.inject({
      method: 'DELETE',
      url: `/api/v1/context/${dropItem!.id}`,
      headers: authHeaders(user.token),
    });

    const afterDelete = await app.inject({
      method: 'GET',
      url: `/api/v1/projects/${projectId}/context/search?q=gamma`,
      headers: authHeaders(user.token),
    });
    expect(afterDelete.statusCode).toBe(200);
    const afterDeleteBody = afterDelete.json() as {
      results: Array<{ relativePath: string | null }>;
    };
    expect(afterDeleteBody.results.some((r) => r.relativePath === 'drop.md')).toBe(false);
    expect(afterDeleteBody.results.some((r) => r.relativePath === 'keep.md')).toBe(true);

    await app.inject({
      method: 'POST',
      url: `/api/v1/workspaces/${workspaceId}/revoke`,
      headers: authHeaders(user.token),
    });

    const afterRevoke = await app.inject({
      method: 'GET',
      url: `/api/v1/projects/${projectId}/context/search?q=gamma`,
      headers: authHeaders(user.token),
    });
    expect((afterRevoke.json() as { total: number }).total).toBe(0);
  }, 120_000);

  it('blocks body-term leaks when shareFiles is off and hardens adversarial inputs', async () => {
    appPromise = setup();
    const app = await appPromise;
    const suffix = Date.now() + 21;

    const register = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/register',
      payload: {
        email: `search-d-${suffix}@example.com`,
        displayName: 'Search D',
        password: 'password-search-d1',
      },
    });
    const user = register.json() as { token: string };
    const org = await app.inject({
      method: 'POST',
      url: '/api/v1/organizations',
      headers: authHeaders(user.token),
      payload: { name: `Search Org D ${suffix}` },
    });
    const organizationId = (org.json() as { organization: { id: string } }).organization.id;
    const project = await app.inject({
      method: 'POST',
      url: `/api/v1/organizations/${organizationId}/projects`,
      headers: authHeaders(user.token),
      payload: { name: `Search Project D ${suffix}` },
    });
    const projectId = (project.json() as { project: { id: string } }).project.id;
    const wsCreate = await app.inject({
      method: 'POST',
      url: `/api/v1/projects/${projectId}/workspaces`,
      headers: authHeaders(user.token),
      payload: { name: `Hardening WS ${suffix}` },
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

    await syncOneItem(app, credential, workspaceId, {
      itemType: 'document',
      relativePath: 'docs/<script>alert(1)</script>.md',
      contentHash: 'search-hash-html-0001',
      contentText: 'uniquebodytoken appears only in body not title',
    });
    await syncOneItem(app, credential, workspaceId, {
      itemType: 'document',
      relativePath: 'docs/other.md',
      contentHash: 'search-hash-html-0002',
      contentText: 'uniquebodytoken also here for equal-ish ranking',
    });

    // Body term searchable while shareFiles enabled
    const before = await app.inject({
      method: 'GET',
      url: `/api/v1/projects/${projectId}/context/search?q=uniquebodytoken`,
      headers: authHeaders(user.token),
    });
    expect(before.statusCode).toBe(200);
    expect((before.json() as { total: number }).total).toBeGreaterThanOrEqual(1);

    // Revoke file content exposure; sticky share may remain discoverable for title matches only
    await app.inject({
      method: 'PATCH',
      url: `/api/v1/workspaces/${workspaceId}/permissions`,
      headers: authHeaders(user.token),
      payload: { permissions: { shareFiles: false, shareToProject: true } },
    });

    const afterShareFilesOff = await app.inject({
      method: 'GET',
      url: `/api/v1/projects/${projectId}/context/search?q=uniquebodytoken`,
      headers: authHeaders(user.token),
    });
    expect(afterShareFilesOff.statusCode).toBe(200);
    expect((afterShareFilesOff.json() as { total: number }).total).toBe(0);

    const titleStill = await app.inject({
      method: 'GET',
      url: `/api/v1/projects/${projectId}/context/search?q=${encodeURIComponent('script')}`,
      headers: authHeaders(user.token),
    });
    expect(titleStill.statusCode).toBe(200);
    const titleBody = titleStill.json() as {
      results: Array<{ relativePath: string | null; snippet?: string | null }>;
    };
    // Path may still match; snippets must not expose body when shareFiles is false
    for (const row of titleBody.results) {
      expect(row.snippet == null || row.snippet === null).toBe(true);
    }

    // LIKE wildcards are literals (no SQL LIKE); percent should not broaden
    const wild = await app.inject({
      method: 'GET',
      url: `/api/v1/projects/${projectId}/context/search?q=${encodeURIComponent('%')}`,
      headers: authHeaders(user.token),
    });
    expect([200, 400]).toContain(wild.statusCode);

    const underscore = await app.inject({
      method: 'GET',
      url: `/api/v1/projects/${projectId}/context/search?q=_`,
      headers: authHeaders(user.token),
    });
    expect([200, 400]).toContain(underscore.statusCode);

    // Unauthorized sourceWorkspaceId filter → empty, not escalate
    const foreignWs = '00000000-0000-4000-8000-000000000099';
    const filtered = await app.inject({
      method: 'GET',
      url: `/api/v1/projects/${projectId}/context/search?q=script&sourceWorkspaceId=${foreignWs}`,
      headers: authHeaders(user.token),
    });
    expect(filtered.statusCode).toBe(200);
    expect((filtered.json() as { total: number }).total).toBe(0);

    // Excessive offset rejected
    const bigOffset = await app.inject({
      method: 'GET',
      url: `/api/v1/projects/${projectId}/context/search?q=script&offset=10001`,
      headers: authHeaders(user.token),
    });
    expect(bigOffset.statusCode).toBe(400);

    const bigLimit = await app.inject({
      method: 'GET',
      url: `/api/v1/projects/${projectId}/context/search?q=script&limit=51`,
      headers: authHeaders(user.token),
    });
    expect(bigLimit.statusCode).toBe(400);

    // Sticky remove + pagination must not resurface item
    await app.inject({
      method: 'PATCH',
      url: `/api/v1/workspaces/${workspaceId}/permissions`,
      headers: authHeaders(user.token),
      payload: { permissions: { shareFiles: true, shareToProject: true } },
    });
    const listed = await app.inject({
      method: 'GET',
      url: `/api/v1/projects/${projectId}/shared-context`,
      headers: authHeaders(user.token),
    });
    const share = (
      listed.json() as { items: Array<{ id: string; relativePath: string | null }> }
    ).items.find((i) => i.relativePath === 'docs/<script>alert(1)</script>.md');
    expect(share).toBeTruthy();
    await app.inject({
      method: 'DELETE',
      url: `/api/v1/projects/${projectId}/shared-context/${share!.id}`,
      headers: authHeaders(user.token),
    });
    const page0 = await app.inject({
      method: 'GET',
      url: `/api/v1/projects/${projectId}/context/search?q=script&limit=50&offset=0`,
      headers: authHeaders(user.token),
    });
    expect(
      (page0.json() as { results: Array<{ relativePath: string | null }> }).results.some(
        (r) => r.relativePath === 'docs/<script>alert(1)</script>.md',
      ),
    ).toBe(false);
  }, 180_000);
});
