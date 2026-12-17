'use client';

import { useEffect, useState, useTransition } from 'react';
import type { WorkspacePermissions } from '@hive/contracts';
import {
  answerProjectContext,
  acceptProjectInvitation,
  createProjectWorkItem,
  handoffProjectWorkItem,
  inviteToProject,
  listMyInvitations,
  listProjectActivity,
  listProjectDependents,
  listProjectWorkItems,
  planProjectContext,
  requestProjectDraftApproval,
  writeProjectDraft,
  assembleProjectContextPack,
  clearWorkspaceContext,
  createOrganization,
  createProject,
  deleteContextItem,
  disableWorkspace,
  getSharedProjectContextStatus,
  getWorkspaceSyncStatus,
  listOrganizations,
  listProjects,
  listSharedProjectContext,
  listWorkspaceContext,
  listWorkspaces,
  loginAccount,
  registerAccount,
  registerWorkspace,
  removeSharedProjectContext,
  reshareProjectContext,
  revokeWorkspace,
  queryProjectContextEvidence,
  refreshProjectDependencies,
  searchProjectContext,
  searchWorkspaceContext,
  updateWorkspacePermissions,
} from '../lib/api-client';
import {
  clearSession,
  getStoredToken,
  getStoredUser,
  storeSession,
  type StoredUser,
} from '../lib/session';

type Organization = {
  id: string;
  name: string;
  role: string;
};

type Project = {
  id: string;
  name: string;
  description: string | null;
};

type Workspace = {
  id: string;
  name: string;
  status: string;
  permissions: WorkspacePermissions;
  lastSeenAt: string | null;
  localRootName?: string | null | undefined;
  lastSyncAt?: string | null | undefined;
  connectorVersion?: string | null | undefined;
};

type ContextItem = {
  id: string;
  itemType: string;
  relativePath: string | null;
  contentHash: string;
  status: string;
  capturedAt: string;
};

type SyncStatus = {
  workspaceId: string;
  workspaceStatus: string;
  localRootName: string | null;
  connectorVersion: string | null;
  lastSyncAt: string | null;
  activeItemCount: number;
  lastSyncRunStatus: string | null;
};

type SharedContextItem = {
  id: string;
  sourceContextItemId: string;
  sourceWorkspaceName: string;
  itemType: string;
  relativePath: string | null;
  contentHash: string;
  status: string;
  sourceItemKey: string;
};

type SearchResultItem = {
  contextItemId: string;
  shareId?: string | undefined;
  sourceWorkspaceName: string;
  itemType: string;
  relativePath: string | null;
  contentHash: string;
  corpus: string;
  score: number;
  matchReasons: string[];
};

type EvidenceItem = {
  evidenceRef: { contextItemId: string; scope: string; shareId?: string | undefined };
  provenance: {
    workspaceName: string;
    itemType: string;
    relativePath: string | null;
    contentHash: string;
  };
  title: string | null;
  retrieval: { score: number; matchReasons: string[] };
};

export function IdentityConsole() {
  const [user, setUser] = useState<StoredUser | null>(null);
  const [email, setEmail] = useState('');
  const [displayName, setDisplayName] = useState('');
  const [password, setPassword] = useState('');
  const [mode, setMode] = useState<'login' | 'register'>('register');
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [organizations, setOrganizations] = useState<Organization[]>([]);
  const [projects, setProjects] = useState<Project[]>([]);
  const [workspaces, setWorkspaces] = useState<Workspace[]>([]);
  const [selectedOrgId, setSelectedOrgId] = useState<string>('');
  const [selectedProjectId, setSelectedProjectId] = useState<string>('');
  const [orgName, setOrgName] = useState('');
  const [projectName, setProjectName] = useState('');
  const [workspaceName, setWorkspaceName] = useState('');
  const [enrollmentCode, setEnrollmentCode] = useState<string | null>(null);
  const [enrollmentExpiresAt, setEnrollmentExpiresAt] = useState<string | null>(null);
  const [contextByWorkspace, setContextByWorkspace] = useState<Record<string, ContextItem[]>>({});
  const [syncByWorkspace, setSyncByWorkspace] = useState<Record<string, SyncStatus>>({});
  const [sharedItems, setSharedItems] = useState<SharedContextItem[]>([]);
  const [sharedStatus, setSharedStatus] = useState<{
    discoverableCount: number;
    removedCount: number;
    staleCount: number;
  } | null>(null);
  const [projectSearchQuery, setProjectSearchQuery] = useState('');
  const [projectSearchResults, setProjectSearchResults] = useState<SearchResultItem[]>([]);
  const [projectSearchTotal, setProjectSearchTotal] = useState<number | null>(null);
  const [projectSearchError, setProjectSearchError] = useState<string | null>(null);
  const [projectSearchLoading, setProjectSearchLoading] = useState(false);
  const [workspaceSearchQuery, setWorkspaceSearchQuery] = useState<Record<string, string>>({});
  const [workspaceSearchResults, setWorkspaceSearchResults] = useState<
    Record<string, SearchResultItem[]>
  >({});
  const [workspaceSearchError, setWorkspaceSearchError] = useState<Record<string, string | null>>(
    {},
  );
  const [workspaceSearchLoading, setWorkspaceSearchLoading] = useState<Record<string, boolean>>({});
  const [evidenceQuery, setEvidenceQuery] = useState('');
  const [evidenceItems, setEvidenceItems] = useState<EvidenceItem[]>([]);
  const [evidenceTotal, setEvidenceTotal] = useState<number | null>(null);
  const [evidenceError, setEvidenceError] = useState<string | null>(null);
  const [evidenceLoading, setEvidenceLoading] = useState(false);
  const [packIncluded, setPackIncluded] = useState<
    Array<{ title: string | null; contentText: string; contentChars: number; reason?: string }>
  >([]);
  const [packOmitted, setPackOmitted] = useState<Array<{ reason: string }>>([]);
  const [packError, setPackError] = useState<string | null>(null);
  const [packLoading, setPackLoading] = useState(false);
  const [answerQuestion, setAnswerQuestion] = useState('');
  const [answerStatus, setAnswerStatus] = useState<string | null>(null);
  const [answerText, setAnswerText] = useState<string | null>(null);
  const [answerClaims, setAnswerClaims] = useState<
    Array<{ status: string; contextItemId?: string | undefined; text: string }>
  >([]);
  const [answerError, setAnswerError] = useState<string | null>(null);
  const [answerLoading, setAnswerLoading] = useState(false);
  const [planStatus, setPlanStatus] = useState<string | null>(null);
  const [planGoal, setPlanGoal] = useState<string | null>(null);
  const [planSteps, setPlanSteps] = useState<
    Array<{ stepId: string; capability: string; title: string; acceptanceCheck: string }>
  >([]);
  const [planError, setPlanError] = useState<string | null>(null);
  const [planLoading, setPlanLoading] = useState(false);
  const [planId, setPlanId] = useState<string | null>(null);
  const [draftStatus, setDraftStatus] = useState<string | null>(null);
  const [draftBody, setDraftBody] = useState<string | null>(null);
  const [draftError, setDraftError] = useState<string | null>(null);
  const [draftLoading, setDraftLoading] = useState(false);
  const [inviteEmail, setInviteEmail] = useState('');
  const [invitations, setInvitations] = useState<
    Array<{ id: string; projectId: string; email: string }>
  >([]);
  const [activityEvents, setActivityEvents] = useState<Array<{ id: string; action: string }>>([]);
  const [workItemTitle, setWorkItemTitle] = useState('');
  const [workItems, setWorkItems] = useState<
    Array<{ id: string; title: string; ownerUserId: string | null }>
  >([]);
  const [handoffEmail, setHandoffEmail] = useState('');
  const [dependentsByItem, setDependentsByItem] = useState<Record<string, string[]>>({});
  const [pending, startTransition] = useTransition();
  const [activeSection, setActiveSection] = useState<'organizations' | 'projects' | 'workspaces'>(
    'organizations',
  );

  async function refreshContext(workspaceId: string) {
    const [status, context] = await Promise.all([
      getWorkspaceSyncStatus(workspaceId),
      listWorkspaceContext(workspaceId),
    ]);
    setSyncByWorkspace((current) => ({ ...current, [workspaceId]: status }));
    setContextByWorkspace((current) => ({ ...current, [workspaceId]: context.items }));
  }

  useEffect(() => {
    const token = getStoredToken();
    const storedUser = getStoredUser();
    if (token && storedUser) {
      setUser(storedUser);
    }
  }, []);

  useEffect(() => {
    if (!user) return;
    startTransition(() => {
      void (async () => {
        try {
          setError(null);
          const [result, pendingInvites] = await Promise.all([
            listOrganizations(),
            listMyInvitations(),
          ]);
          setOrganizations(result.organizations);
          setInvitations(pendingInvites.invitations);
          if (!selectedOrgId && result.organizations[0]) {
            setSelectedOrgId(result.organizations[0].id);
          }
        } catch (err) {
          setError(err instanceof Error ? err.message : 'Failed to load organizations');
        }
      })();
    });
  }, [user, selectedOrgId]);

  useEffect(() => {
    if (!user || !selectedOrgId) {
      setProjects([]);
      return;
    }
    startTransition(() => {
      void (async () => {
        try {
          const result = await listProjects(selectedOrgId);
          setProjects(result.projects);
          if (!selectedProjectId && result.projects[0]) {
            setSelectedProjectId(result.projects[0].id);
          }
        } catch (err) {
          setError(err instanceof Error ? err.message : 'Failed to load projects');
        }
      })();
    });
  }, [user, selectedOrgId, selectedProjectId]);

  useEffect(() => {
    if (!user || !selectedProjectId) {
      setWorkspaces([]);
      return;
    }
    startTransition(() => {
      void (async () => {
        try {
          const result = await listWorkspaces(selectedProjectId);
          setWorkspaces(result.workspaces);
        } catch (err) {
          setError(err instanceof Error ? err.message : 'Failed to load workspaces');
        }
      })();
    });
  }, [user, selectedProjectId]);

  useEffect(() => {
    if (!user) return;
    const nodes = ['organizations', 'projects', 'workspaces']
      .map((id) => document.getElementById(id))
      .filter((node): node is HTMLElement => node instanceof HTMLElement);
    if (nodes.length === 0) return;
    const observer = new IntersectionObserver(
      (entries) => {
        const visible = entries
          .filter((entry) => entry.isIntersecting)
          .sort((left, right) => right.intersectionRatio - left.intersectionRatio)[0];
        const id = visible?.target.id;
        if (id === 'organizations' || id === 'projects' || id === 'workspaces') {
          setActiveSection(id);
        }
      },
      { rootMargin: '-28% 0px -55% 0px', threshold: [0.12, 0.35] },
    );
    for (const node of nodes) observer.observe(node);
    return () => observer.disconnect();
  }, [user]);

  async function handleAuth(event: React.FormEvent) {
    event.preventDefault();
    setError(null);
    setNotice(null);
    try {
      const result =
        mode === 'register'
          ? await registerAccount({ email, displayName, password })
          : await loginAccount({ email, password });
      storeSession(result.token, result.user);
      setUser(result.user);
      setPassword('');
      setNotice('Signed in. Session token is stored locally in this browser.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Authentication failed');
    }
  }

  if (!user) {
    return (
      <section className="hive-session">
        <div>
          <p className="hive-front-kicker">Console</p>
          <h2 className="hive-session-title">
            {mode === 'register' ? 'Create an Eye account' : 'Sign in'}
          </h2>
          <p className="hive-hero-copy">
            A Hive bearer token stays in this browser. Passwords are not written to API logs.
          </p>
        </div>
        <div className="hive-session-card">
          <form className="space-y-3" onSubmit={(event) => void handleAuth(event)}>
            <input
              className="w-full rounded-lg border px-3 py-2"
              placeholder="Email"
              value={email}
              onChange={(event) => setEmail(event.target.value)}
              required
            />
            {mode === 'register' ? (
              <input
                className="w-full rounded-lg border px-3 py-2"
                placeholder="Display name"
                value={displayName}
                onChange={(event) => setDisplayName(event.target.value)}
                required
              />
            ) : null}
            <input
              className="w-full rounded-lg border px-3 py-2"
              placeholder="Password (10+ chars)"
              type="password"
              value={password}
              onChange={(event) => setPassword(event.target.value)}
              required
            />
            <button type="submit" className="hive-btn">
              {mode === 'register' ? 'Register' : 'Sign in'}
            </button>
          </form>
          <button
            type="button"
            className="hive-session-switch"
            onClick={() => setMode(mode === 'register' ? 'login' : 'register')}
          >
            {mode === 'register' ? 'Already have an account? Sign in' : 'Need an account? Register'}
          </button>
          {error ? <p className="text-sm text-[color:var(--hive-clay)]">{error}</p> : null}
        </div>
      </section>
    );
  }

  return (
    <div className="hive-console space-y-8">
      <section className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-[color:var(--hive-line)] bg-[color:var(--hive-panel)] p-5">
        <div>
          <p className="hive-front-kicker">Signed in</p>
          <h2 className="text-xl text-[color:var(--hive-bone)]">{user.displayName}</h2>
          <p className="text-sm text-[color:var(--hive-muted)]">{user.email}</p>
        </div>
        <button
          type="button"
          className="rounded-lg border px-3 py-2 text-sm"
          onClick={() => {
            clearSession();
            setUser(null);
            setOrganizations([]);
            setProjects([]);
            setWorkspaces([]);
          }}
        >
          Sign out
        </button>
      </section>

      {error ? <p className="text-sm text-[color:var(--hive-clay)]">{error}</p> : null}
      {notice ? (
        <p className="font-mono text-xs tracking-[0.08em] text-[color:var(--hive-signal)]">
          {notice}
        </p>
      ) : null}
      {pending ? (
        <p className="font-mono text-xs tracking-[0.14em] text-[color:var(--hive-muted)] uppercase">
          Refreshing…
        </p>
      ) : null}

      <div className="hive-console-frame">
        <nav className="hive-rail" aria-label="Console sections">
          {(
            [
              ['organizations', 'Organizations'],
              ['projects', 'Projects'],
              ['workspaces', 'Workspaces'],
            ] as const
          ).map(([id, label]) => (
            <a
              key={id}
              href={`#${id}`}
              className={activeSection === id ? 'is-active' : undefined}
              aria-current={activeSection === id ? 'location' : undefined}
            >
              {label}
            </a>
          ))}
        </nav>
        <div className="space-y-8">
          <section
            id="organizations"
            className={`hive-section space-y-3${activeSection === 'organizations' ? ' is-active' : ''}`}
          >
            <h3 className="text-2xl text-[color:var(--hive-bone)]">Organizations</h3>
            <div className="flex flex-wrap gap-2">
              <input
                className="rounded-lg border px-3 py-2"
                placeholder="New organization name"
                value={orgName}
                onChange={(event) => setOrgName(event.target.value)}
              />
              <button
                type="button"
                className="hive-btn"
                onClick={() => {
                  startTransition(() => {
                    void (async () => {
                      try {
                        const result = await createOrganization(orgName);
                        setOrgName('');
                        setOrganizations((current) => [...current, result.organization]);
                        setSelectedOrgId(result.organization.id);
                        setNotice('Organization created.');
                      } catch (err) {
                        setError(err instanceof Error ? err.message : 'Create organization failed');
                      }
                    })();
                  });
                }}
              >
                Create organization
              </button>
            </div>
            <select
              className="w-full max-w-md rounded-lg border px-3 py-2"
              value={selectedOrgId}
              onChange={(event) => {
                setSelectedOrgId(event.target.value);
                setSelectedProjectId('');
              }}
            >
              <option value="">Select organization</option>
              {organizations.map((org) => (
                <option key={org.id} value={org.id}>
                  {org.name} ({org.role})
                </option>
              ))}
            </select>
          </section>

          <section
            id="projects"
            className={`hive-section space-y-3${activeSection === 'projects' ? ' is-active' : ''}`}
          >
            <h3 className="text-2xl text-[color:var(--hive-bone)]">Projects</h3>
            <div className="flex flex-wrap gap-2">
              <input
                className="rounded-lg border px-3 py-2"
                placeholder="New project name"
                value={projectName}
                onChange={(event) => setProjectName(event.target.value)}
              />
              <button
                type="button"
                className="hive-btn"
                disabled={!selectedOrgId}
                onClick={() => {
                  if (!selectedOrgId) return;
                  startTransition(() => {
                    void (async () => {
                      try {
                        const result = await createProject(selectedOrgId, projectName);
                        setProjectName('');
                        setProjects((current) => [...current, result.project]);
                        setSelectedProjectId(result.project.id);
                        setNotice('Project created.');
                      } catch (err) {
                        setError(err instanceof Error ? err.message : 'Create project failed');
                      }
                    })();
                  });
                }}
              >
                Create project
              </button>
            </div>
            <select
              className="w-full max-w-md rounded-lg border px-3 py-2"
              value={selectedProjectId}
              onChange={(event) => {
                setSelectedProjectId(event.target.value);
                setSharedItems([]);
                setSharedStatus(null);
                setProjectSearchResults([]);
                setProjectSearchTotal(null);
                setProjectSearchError(null);
                setProjectSearchQuery('');
                setEvidenceItems([]);
                setEvidenceTotal(null);
                setEvidenceError(null);
                setEvidenceQuery('');
              }}
            >
              <option value="">Select project</option>
              {projects.map((project) => (
                <option key={project.id} value={project.id}>
                  {project.name}
                </option>
              ))}
            </select>

            {invitations.length > 0 ? (
              <ul className="space-y-1 text-sm">
                {invitations.map((invitation) => (
                  <li key={invitation.id}>
                    Invitation to project {invitation.projectId}
                    <button
                      type="button"
                      className="ml-2 underline"
                      onClick={() => {
                        startTransition(() => {
                          void (async () => {
                            try {
                              await acceptProjectInvitation(invitation.id);
                              setInvitations((current) =>
                                current.filter((item) => item.id !== invitation.id),
                              );
                              setNotice('Invitation accepted.');
                              const orgs = await listOrganizations();
                              setOrganizations(orgs.organizations);
                            } catch (err) {
                              setError(err instanceof Error ? err.message : 'Accept failed');
                            }
                          })();
                        });
                      }}
                    >
                      Accept
                    </button>
                  </li>
                ))}
              </ul>
            ) : null}

            {selectedProjectId ? (
              <div className="space-y-2 rounded-xl border border-[color:var(--hive-line)] bg-[color:var(--hive-panel)] p-4">
                <h4 className="text-lg text-[color:var(--hive-bone)]">Team</h4>
                <div className="flex flex-wrap gap-2">
                  <input
                    className="rounded border px-2 py-1 text-sm"
                    placeholder="Invite existing account by email"
                    value={inviteEmail}
                    onChange={(event) => setInviteEmail(event.target.value)}
                  />
                  <button
                    type="button"
                    className="rounded border px-2 py-1 text-xs"
                    onClick={() => {
                      startTransition(() => {
                        void (async () => {
                          try {
                            await inviteToProject(selectedProjectId, inviteEmail);
                            setInviteEmail('');
                            setNotice('Invitation sent.');
                          } catch (err) {
                            setError(err instanceof Error ? err.message : 'Invite failed');
                          }
                        })();
                      });
                    }}
                  >
                    Invite
                  </button>
                  <button
                    type="button"
                    className="rounded border px-2 py-1 text-xs"
                    onClick={() => {
                      startTransition(() => {
                        void (async () => {
                          try {
                            const [activity, items] = await Promise.all([
                              listProjectActivity(selectedProjectId),
                              listProjectWorkItems(selectedProjectId),
                            ]);
                            setActivityEvents(activity.events);
                            setWorkItems(items.workItems);
                          } catch (err) {
                            setError(err instanceof Error ? err.message : 'Team load failed');
                          }
                        })();
                      });
                    }}
                  >
                    Load activity and work
                  </button>
                </div>
                <ul className="space-y-1 text-xs">
                  {activityEvents.map((event) => (
                    <li key={event.id}>{event.action}</li>
                  ))}
                </ul>
                <div className="flex flex-wrap gap-2">
                  <input
                    className="rounded border px-2 py-1 text-sm"
                    placeholder="Work item title"
                    value={workItemTitle}
                    onChange={(event) => setWorkItemTitle(event.target.value)}
                  />
                  <button
                    type="button"
                    className="rounded border px-2 py-1 text-xs"
                    onClick={() => {
                      startTransition(() => {
                        void (async () => {
                          try {
                            const created = await createProjectWorkItem(
                              selectedProjectId,
                              workItemTitle,
                            );
                            setWorkItemTitle('');
                            setWorkItems((current) => [created.workItem, ...current]);
                          } catch (err) {
                            setError(err instanceof Error ? err.message : 'Work item failed');
                          }
                        })();
                      });
                    }}
                  >
                    Create work item
                  </button>
                </div>
                <ul className="space-y-1 text-sm">
                  {workItems.map((item) => (
                    <li key={item.id}>
                      {item.title}
                      <input
                        className="ml-2 rounded border px-2 py-1 text-xs"
                        placeholder="Hand off to email"
                        value={handoffEmail}
                        onChange={(event) => setHandoffEmail(event.target.value)}
                      />
                      <button
                        type="button"
                        className="ml-2 underline"
                        onClick={() => {
                          startTransition(() => {
                            void (async () => {
                              try {
                                const handed = await handoffProjectWorkItem(
                                  selectedProjectId,
                                  item.id,
                                  handoffEmail,
                                );
                                setWorkItems((current) =>
                                  current.map((entry) =>
                                    entry.id === item.id ? handed.workItem : entry,
                                  ),
                                );
                                setNotice('Work item handed off.');
                              } catch (err) {
                                setError(err instanceof Error ? err.message : 'Handoff failed');
                              }
                            })();
                          });
                        }}
                      >
                        Hand off
                      </button>
                    </li>
                  ))}
                </ul>
              </div>
            ) : null}

            {selectedProjectId ? (
              <div className="space-y-2 rounded-xl border border-[color:var(--hive-line)] bg-[color:var(--hive-panel)] p-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <h4 className="text-lg text-[color:var(--hive-bone)]">
                      Shared project context
                    </h4>
                    <p className="text-xs text-[color:var(--hive-muted)]">
                      Discoverable items opted in via workspace <code>shareToProject</code>.
                      Distinct from workspace-local captures below.
                    </p>
                  </div>
                  <button
                    type="button"
                    className="rounded border px-2 py-1 text-xs"
                    onClick={() => {
                      startTransition(() => {
                        void (async () => {
                          try {
                            const [list, status] = await Promise.all([
                              listSharedProjectContext(selectedProjectId),
                              getSharedProjectContextStatus(selectedProjectId),
                            ]);
                            setSharedItems(list.items);
                            setSharedStatus({
                              discoverableCount: status.discoverableCount,
                              removedCount: status.removedCount,
                              staleCount: status.staleCount,
                            });
                            setNotice('Shared project context refreshed.');
                          } catch (err) {
                            setError(
                              err instanceof Error ? err.message : 'Shared context load failed',
                            );
                          }
                        })();
                      });
                    }}
                  >
                    Refresh shared context
                  </button>
                  <button
                    type="button"
                    className="rounded border px-2 py-1 text-xs"
                    onClick={() => {
                      startTransition(() => {
                        void (async () => {
                          try {
                            const recorded = await refreshProjectDependencies(selectedProjectId);
                            setNotice(`Recorded ${recorded.edgeCount} dependency edges.`);
                          } catch (err) {
                            setError(
                              err instanceof Error ? err.message : 'Dependency refresh failed',
                            );
                          }
                        })();
                      });
                    }}
                  >
                    Record dependencies
                  </button>
                </div>
                {sharedStatus ? (
                  <p className="text-xs text-[color:var(--hive-muted)]">
                    Discoverable: {sharedStatus.discoverableCount} · Removed:{' '}
                    {sharedStatus.removedCount} · Stale: {sharedStatus.staleCount}
                  </p>
                ) : null}
                <ul className="space-y-1 text-xs">
                  {sharedItems.length === 0 ? (
                    <li className="text-[color:var(--hive-muted)]">
                      No discoverable shared items (enable shareToProject on a workspace after
                      sync).
                    </li>
                  ) : (
                    sharedItems.map((item) => (
                      <li
                        key={item.id}
                        className="flex flex-wrap items-center justify-between gap-2 rounded border border-[color:var(--hive-line)] px-2 py-1"
                      >
                        <span>
                          {item.sourceWorkspaceName} · {item.itemType}
                          {item.relativePath ? ` · ${item.relativePath}` : ''} ·{' '}
                          {item.contentHash.slice(0, 12)}… · {item.status}
                        </span>
                        <span className="flex flex-wrap gap-2">
                          <button
                            type="button"
                            className="underline"
                            onClick={() => {
                              startTransition(() => {
                                void (async () => {
                                  try {
                                    const impact = await listProjectDependents(
                                      selectedProjectId,
                                      item.sourceContextItemId,
                                    );
                                    setDependentsByItem((current) => ({
                                      ...current,
                                      [item.id]: impact.dependents.map(
                                        (dependent) => dependent.label,
                                      ),
                                    }));
                                  } catch (err) {
                                    setError(
                                      err instanceof Error
                                        ? err.message
                                        : 'Dependency lookup failed',
                                    );
                                  }
                                })();
                              });
                            }}
                          >
                            What depends on this
                          </button>
                          <button
                            type="button"
                            className="underline"
                            onClick={() => {
                              if (!window.confirm('Remove this item from project sharing?')) return;
                              startTransition(() => {
                                void (async () => {
                                  try {
                                    await removeSharedProjectContext(selectedProjectId, item.id);
                                    const [list, status] = await Promise.all([
                                      listSharedProjectContext(selectedProjectId),
                                      getSharedProjectContextStatus(selectedProjectId),
                                    ]);
                                    setSharedItems(list.items);
                                    setSharedStatus({
                                      discoverableCount: status.discoverableCount,
                                      removedCount: status.removedCount,
                                      staleCount: status.staleCount,
                                    });
                                  } catch (err) {
                                    setError(
                                      err instanceof Error ? err.message : 'Remove share failed',
                                    );
                                  }
                                })();
                              });
                            }}
                          >
                            Remove from sharing
                          </button>
                        </span>
                        {dependentsByItem[item.id] ? (
                          <span className="basis-full font-mono text-[0.68rem] tracking-[0.08em] text-[color:var(--hive-muted)] uppercase">
                            Dependents:{' '}
                            {dependentsByItem[item.id]!.length > 0
                              ? dependentsByItem[item.id]!.join(', ')
                              : 'none'}
                          </span>
                        ) : null}
                      </li>
                    ))
                  )}
                </ul>

                <div className="mt-4 space-y-2 border-t border-[color:var(--hive-line)] pt-3">
                  <h5 className="text-sm font-medium text-[color:var(--hive-bone)]">
                    Lexical search (shared)
                  </h5>
                  <div className="flex flex-wrap gap-2">
                    <input
                      className="min-w-[12rem] flex-1 rounded border px-2 py-1 text-sm"
                      placeholder="Search eligible shared context"
                      value={projectSearchQuery}
                      onChange={(event) => setProjectSearchQuery(event.target.value)}
                    />
                    <button
                      type="button"
                      className="rounded border px-2 py-1 text-xs"
                      disabled={projectSearchLoading}
                      onClick={() => {
                        setProjectSearchLoading(true);
                        setProjectSearchError(null);
                        startTransition(() => {
                          void (async () => {
                            try {
                              const result = await searchProjectContext(
                                selectedProjectId,
                                projectSearchQuery,
                              );
                              setProjectSearchResults(result.results);
                              setProjectSearchTotal(result.total);
                            } catch (err) {
                              setProjectSearchResults([]);
                              setProjectSearchTotal(null);
                              setProjectSearchError(
                                err instanceof Error ? err.message : 'Search failed',
                              );
                            } finally {
                              setProjectSearchLoading(false);
                            }
                          })();
                        });
                      }}
                    >
                      Search
                    </button>
                  </div>
                  {projectSearchLoading ? (
                    <p className="text-xs text-[color:var(--hive-muted)]">Searching…</p>
                  ) : null}
                  {projectSearchError ? (
                    <p className="text-xs text-[color:var(--hive-clay)]">{projectSearchError}</p>
                  ) : null}
                  {!projectSearchLoading &&
                  !projectSearchError &&
                  projectSearchTotal !== null &&
                  projectSearchResults.length === 0 ? (
                    <p className="text-xs text-[color:var(--hive-muted)]">No matching results.</p>
                  ) : null}
                  <ul className="space-y-1 text-xs">
                    {projectSearchResults.map((item) => (
                      <li
                        key={item.contextItemId}
                        className="rounded border border-[color:var(--hive-line)] px-2 py-1"
                      >
                        {item.relativePath ?? item.itemType} · {item.sourceWorkspaceName} · score{' '}
                        {item.score} · {item.contentHash.slice(0, 12)}… ·{' '}
                        {item.matchReasons.join(', ')}
                      </li>
                    ))}
                  </ul>
                  {projectSearchTotal !== null && projectSearchResults.length > 0 ? (
                    <p className="text-xs text-[color:var(--hive-muted)]">
                      Showing {projectSearchResults.length} of {projectSearchTotal}
                    </p>
                  ) : null}
                </div>

                <div className="mt-4 space-y-2 border-t border-[color:var(--hive-line)] pt-3">
                  <h5 className="text-sm font-medium text-[color:var(--hive-bone)]">
                    Context evidence query
                  </h5>
                  <p className="text-xs text-[color:var(--hive-muted)]">
                    Typed evidence over M4 retrieval (bounded candidate window; not a complete
                    corpus count).
                  </p>
                  <div className="flex flex-wrap gap-2">
                    <input
                      className="min-w-[12rem] flex-1 rounded border px-2 py-1 text-sm"
                      placeholder="Query shared context as evidence"
                      value={evidenceQuery}
                      onChange={(event) => setEvidenceQuery(event.target.value)}
                    />
                    <button
                      type="button"
                      className="rounded border px-2 py-1 text-xs"
                      disabled={evidenceLoading}
                      onClick={() => {
                        setEvidenceLoading(true);
                        setEvidenceError(null);
                        startTransition(() => {
                          void (async () => {
                            try {
                              const result = await queryProjectContextEvidence(
                                selectedProjectId,
                                evidenceQuery,
                              );
                              setEvidenceItems(result.evidence);
                              setEvidenceTotal(result.total);
                            } catch (err) {
                              setEvidenceItems([]);
                              setEvidenceTotal(null);
                              setEvidenceError(err instanceof Error ? err.message : 'Query failed');
                            } finally {
                              setEvidenceLoading(false);
                            }
                          })();
                        });
                      }}
                    >
                      Query evidence
                    </button>
                  </div>
                  {evidenceLoading ? (
                    <p className="text-xs text-[color:var(--hive-muted)]">Querying…</p>
                  ) : null}
                  {evidenceError ? (
                    <p className="text-xs text-[color:var(--hive-clay)]">{evidenceError}</p>
                  ) : null}
                  {!evidenceLoading &&
                  !evidenceError &&
                  evidenceTotal !== null &&
                  evidenceItems.length === 0 ? (
                    <p className="text-xs text-[color:var(--hive-muted)]">No evidence.</p>
                  ) : null}
                  <ul className="space-y-1 text-xs">
                    {evidenceItems.map((item) => (
                      <li
                        key={item.evidenceRef.contextItemId}
                        className="rounded border border-[color:var(--hive-line)] px-2 py-1"
                      >
                        {item.title ?? item.provenance.itemType} · {item.provenance.workspaceName} ·{' '}
                        {item.evidenceRef.scope} · score {item.retrieval.score} ·{' '}
                        {item.retrieval.matchReasons.join(', ')} ·{' '}
                        {item.provenance.contentHash.slice(0, 12)}…
                      </li>
                    ))}
                  </ul>
                  {evidenceTotal !== null && evidenceItems.length > 0 ? (
                    <p className="text-xs text-[color:var(--hive-muted)]">
                      Showing {evidenceItems.length} of {evidenceTotal} (bounded window)
                    </p>
                  ) : null}
                  <div className="mt-2 flex flex-wrap gap-2">
                    <button
                      type="button"
                      className="rounded border px-2 py-1 text-xs"
                      disabled={packLoading || evidenceItems.length === 0}
                      onClick={() => {
                        setPackLoading(true);
                        setPackError(null);
                        startTransition(() => {
                          void (async () => {
                            try {
                              const projectEvidence = evidenceItems
                                .filter(
                                  (item) =>
                                    item.evidenceRef.scope === 'project_shared' &&
                                    typeof item.evidenceRef.shareId === 'string',
                                )
                                .slice(0, 10)
                                .map((item) => ({
                                  evidenceRef: {
                                    contextItemId: item.evidenceRef.contextItemId,
                                    scope: 'project_shared' as const,
                                    shareId: item.evidenceRef.shareId!,
                                  },
                                  expectedContentHash: item.provenance.contentHash,
                                }));
                              const result = await assembleProjectContextPack(
                                selectedProjectId,
                                projectEvidence,
                              );
                              setPackIncluded(
                                result.included.map((item) => ({
                                  title: item.title,
                                  contentText: item.contentText,
                                  contentChars: item.contentChars,
                                })),
                              );
                              setPackOmitted(
                                result.omitted.map((item) => ({ reason: item.reason })),
                              );
                            } catch (err) {
                              setPackIncluded([]);
                              setPackOmitted([]);
                              setPackError(err instanceof Error ? err.message : 'Assemble failed');
                            } finally {
                              setPackLoading(false);
                            }
                          })();
                        });
                      }}
                    >
                      Assemble context pack
                    </button>
                  </div>
                  {packLoading ? (
                    <p className="text-xs text-[color:var(--hive-muted)]">Assembling…</p>
                  ) : null}
                  {packError ? (
                    <p className="text-xs text-[color:var(--hive-clay)]">{packError}</p>
                  ) : null}
                  {packIncluded.length > 0 ? (
                    <ul className="space-y-2 text-xs">
                      {packIncluded.map((item, index) => (
                        <li
                          key={`${item.title ?? 'item'}-${index}`}
                          className="rounded border border-[color:var(--hive-line)] px-2 py-1"
                        >
                          <p className="font-medium">
                            {item.title ?? 'item'} · {item.contentChars} chars
                          </p>
                          <pre className="mt-1 whitespace-pre-wrap break-words font-mono text-[color:var(--hive-bone)]">
                            {item.contentText}
                          </pre>
                        </li>
                      ))}
                    </ul>
                  ) : null}
                  {packOmitted.length > 0 ? (
                    <p className="text-xs text-[color:var(--hive-muted)]">
                      Omitted {packOmitted.length}: {packOmitted.map((o) => o.reason).join(', ')}
                    </p>
                  ) : null}
                  <div className="mt-3 space-y-2 border-t border-[color:var(--hive-line)] pt-3">
                    <h5 className="text-sm font-medium text-[color:var(--hive-bone)]">
                      Ask from authorized evidence
                    </h5>
                    <p className="text-xs text-[color:var(--hive-muted)]">
                      The answer uses only the current evidence list after Hive re-checks access.
                      With no model configured, Hive returns matching excerpts.
                    </p>
                    <div className="flex flex-wrap gap-2">
                      <input
                        className="min-w-[12rem] flex-1 rounded border px-2 py-1 text-sm"
                        placeholder="Question about the evidence"
                        value={answerQuestion}
                        onChange={(event) => setAnswerQuestion(event.target.value)}
                      />
                      <button
                        type="button"
                        className="rounded border px-2 py-1 text-xs"
                        disabled={
                          answerLoading || evidenceItems.length === 0 || !answerQuestion.trim()
                        }
                        onClick={() => {
                          setAnswerLoading(true);
                          setAnswerError(null);
                          startTransition(() => {
                            void (async () => {
                              try {
                                const projectEvidence = evidenceItems
                                  .filter(
                                    (item) =>
                                      item.evidenceRef.scope === 'project_shared' &&
                                      typeof item.evidenceRef.shareId === 'string',
                                  )
                                  .slice(0, 10)
                                  .map((item) => ({
                                    evidenceRef: {
                                      contextItemId: item.evidenceRef.contextItemId,
                                      scope: 'project_shared' as const,
                                      shareId: item.evidenceRef.shareId!,
                                    },
                                    expectedContentHash: item.provenance.contentHash,
                                  }));
                                const result = await answerProjectContext(
                                  selectedProjectId,
                                  answerQuestion,
                                  projectEvidence,
                                );
                                setAnswerStatus(result.status);
                                setAnswerText(result.answer);
                                setAnswerClaims(result.claims);
                              } catch (err) {
                                setAnswerStatus(null);
                                setAnswerText(null);
                                setAnswerClaims([]);
                                setAnswerError(
                                  err instanceof Error ? err.message : 'Answer failed',
                                );
                              } finally {
                                setAnswerLoading(false);
                              }
                            })();
                          });
                        }}
                      >
                        Ask Hive
                      </button>
                    </div>
                    {answerLoading ? (
                      <p className="text-xs text-[color:var(--hive-muted)]">Answering…</p>
                    ) : null}
                    {answerError ? (
                      <p className="text-xs text-[color:var(--hive-clay)]">{answerError}</p>
                    ) : null}
                    {answerText ? (
                      <div className="space-y-1 text-xs">
                        <p className="font-mono text-[0.68rem] tracking-[0.16em] text-[color:var(--hive-signal)] uppercase">
                          {answerStatus}
                        </p>
                        <p className="whitespace-pre-wrap break-words">{answerText}</p>
                        <ul className="space-y-1">
                          {answerClaims.map((claim, index) => {
                            const source = evidenceItems.find(
                              (item) => item.evidenceRef.contextItemId === claim.contextItemId,
                            );
                            return (
                              <li key={`${claim.contextItemId ?? 'claim'}-${index}`}>
                                {claim.status}
                                {source?.title ? ` · ${source.title}` : ''}
                                {claim.status === 'supported' ? `: ${claim.text}` : ''}
                              </li>
                            );
                          })}
                        </ul>
                      </div>
                    ) : null}
                  </div>
                  <div className="mt-3 space-y-2 border-t border-[color:var(--hive-line)] pt-3">
                    <h5 className="text-sm font-medium text-[color:var(--hive-bone)]">
                      Propose a plan for review
                    </h5>
                    <p className="text-xs text-[color:var(--hive-muted)]">
                      Hive proposes steps from the authorized pack only. Nothing runs until a later
                      approval.
                    </p>
                    <button
                      type="button"
                      className="rounded border px-2 py-1 text-xs"
                      disabled={planLoading || evidenceItems.length === 0 || !answerQuestion.trim()}
                      onClick={() => {
                        setPlanLoading(true);
                        setPlanError(null);
                        startTransition(() => {
                          void (async () => {
                            try {
                              const projectEvidence = evidenceItems
                                .filter(
                                  (item) =>
                                    item.evidenceRef.scope === 'project_shared' &&
                                    typeof item.evidenceRef.shareId === 'string',
                                )
                                .slice(0, 10)
                                .map((item) => ({
                                  evidenceRef: {
                                    contextItemId: item.evidenceRef.contextItemId,
                                    scope: 'project_shared' as const,
                                    shareId: item.evidenceRef.shareId!,
                                  },
                                  expectedContentHash: item.provenance.contentHash,
                                }));
                              const result = await planProjectContext(
                                selectedProjectId,
                                answerQuestion,
                                projectEvidence,
                              );
                              setPlanStatus(result.status);
                              setPlanId(result.id);
                              setPlanGoal(result.goal);
                              setDraftStatus(null);
                              setDraftBody(null);
                              setPlanSteps(
                                result.steps.map((step) => ({
                                  stepId: step.stepId,
                                  capability: step.capability,
                                  title: step.title,
                                  acceptanceCheck: step.acceptanceCheck,
                                })),
                              );
                            } catch (err) {
                              setPlanStatus(null);
                              setPlanId(null);
                              setPlanGoal(null);
                              setPlanSteps([]);
                              setPlanError(err instanceof Error ? err.message : 'Plan failed');
                            } finally {
                              setPlanLoading(false);
                            }
                          })();
                        });
                      }}
                    >
                      Propose plan
                    </button>
                    {planLoading ? (
                      <p className="text-xs text-[color:var(--hive-muted)]">Planning…</p>
                    ) : null}
                    {planError ? (
                      <p className="text-xs text-[color:var(--hive-clay)]">{planError}</p>
                    ) : null}
                    {planGoal ? (
                      <div className="space-y-1 text-xs">
                        <p className="font-mono text-[0.68rem] tracking-[0.16em] text-[color:var(--hive-signal)] uppercase">
                          {planStatus}
                        </p>
                        <p className="whitespace-pre-wrap break-words">{planGoal}</p>
                        <ul className="space-y-1">
                          {planSteps.map((step) => (
                            <li key={step.stepId}>
                              {step.capability}: {step.title}. Check: {step.acceptanceCheck}
                              {step.capability === 'draft_summary' && planId ? (
                                <button
                                  type="button"
                                  className="ml-2 underline"
                                  disabled={draftLoading}
                                  onClick={() => {
                                    if (!planId) return;
                                    setDraftLoading(true);
                                    setDraftError(null);
                                    startTransition(() => {
                                      void (async () => {
                                        try {
                                          const approval = await requestProjectDraftApproval(
                                            selectedProjectId,
                                            planId,
                                            step.stepId,
                                          );
                                          const draft = await writeProjectDraft(
                                            selectedProjectId,
                                            planId,
                                            approval.approvalId,
                                          );
                                          setDraftStatus(draft.status);
                                          setDraftBody(draft.body);
                                        } catch (err) {
                                          setDraftStatus(null);
                                          setDraftBody(null);
                                          setDraftError(
                                            err instanceof Error ? err.message : 'Draft failed',
                                          );
                                        } finally {
                                          setDraftLoading(false);
                                        }
                                      })();
                                    });
                                  }}
                                >
                                  Approve and write draft
                                </button>
                              ) : null}
                            </li>
                          ))}
                        </ul>
                        {draftError ? (
                          <p className="text-[color:var(--hive-clay)]">{draftError}</p>
                        ) : null}
                        {draftBody ? (
                          <div>
                            <p className="font-mono text-[0.68rem] tracking-[0.16em] text-[color:var(--hive-signal)] uppercase">
                              {draftStatus}
                            </p>
                            <p className="whitespace-pre-wrap break-words">{draftBody}</p>
                          </div>
                        ) : null}
                      </div>
                    ) : null}
                  </div>
                </div>
              </div>
            ) : null}
          </section>

          <section
            id="workspaces"
            className={`hive-section space-y-3${activeSection === 'workspaces' ? ' is-active' : ''}`}
          >
            <h3 className="text-2xl text-[color:var(--hive-bone)]">Workspaces</h3>
            <div className="flex flex-wrap gap-2">
              <input
                className="rounded-lg border px-3 py-2"
                placeholder="Register workspace name"
                value={workspaceName}
                onChange={(event) => setWorkspaceName(event.target.value)}
              />
              <button
                type="button"
                className="hive-btn"
                disabled={!selectedProjectId}
                onClick={() => {
                  if (!selectedProjectId) return;
                  startTransition(() => {
                    void (async () => {
                      try {
                        const result = await registerWorkspace(selectedProjectId, workspaceName);
                        setWorkspaceName('');
                        setWorkspaces((current) => [...current, result.workspace]);
                        setEnrollmentCode(result.enrollmentCode);
                        setEnrollmentExpiresAt(result.enrollmentExpiresAt);
                        setNotice(
                          'Workspace registered. Copy the enrollment code now — it will not be shown again.',
                        );
                      } catch (err) {
                        setError(err instanceof Error ? err.message : 'Register workspace failed');
                      }
                    })();
                  });
                }}
              >
                Register workspace
              </button>
            </div>

            {enrollmentCode ? (
              <div className="hive-code-banner">
                <p className="font-medium">One-time enrollment code</p>
                <code className="mt-2 block break-all">{enrollmentCode}</code>
                <p className="mt-2 text-xs">Expires at {enrollmentExpiresAt}</p>
                <p className="mt-1 text-xs">
                  Use `POST /api/v1/workspaces/enroll` with this code. The workspace credential
                  returned there is also shown only once.
                </p>
                <button
                  type="button"
                  className="mt-3 underline"
                  onClick={() => {
                    setEnrollmentCode(null);
                    setEnrollmentExpiresAt(null);
                  }}
                >
                  Dismiss
                </button>
              </div>
            ) : null}

            <div className="space-y-4">
              {workspaces.length === 0 ? (
                <div className="rounded-xl border border-dashed border-[color:var(--hive-line)] bg-[color:var(--hive-panel)] p-5 text-sm">
                  No workspaces yet.
                </div>
              ) : (
                workspaces.map((workspace) => (
                  <article
                    key={workspace.id}
                    className="rounded-xl border border-[color:var(--hive-line)] bg-[color:var(--hive-panel)] p-4"
                  >
                    <div className="flex flex-wrap items-start justify-between gap-3">
                      <div>
                        <h4 className="text-lg text-[color:var(--hive-bone)]">{workspace.name}</h4>
                        <p className="font-mono text-[0.68rem] tracking-[0.16em] text-[color:var(--hive-muted)] uppercase">
                          Status: {workspace.status}
                        </p>
                        <p className="text-xs text-[color:var(--hive-muted)]">
                          Last seen:{' '}
                          {workspace.lastSeenAt
                            ? new Date(workspace.lastSeenAt).toLocaleString()
                            : 'never'}
                        </p>
                      </div>
                      <div className="flex flex-wrap gap-2">
                        <button
                          type="button"
                          className="rounded border px-2 py-1 text-xs"
                          onClick={() => {
                            startTransition(() => {
                              void (async () => {
                                try {
                                  const result = await disableWorkspace(workspace.id);
                                  setWorkspaces((current) =>
                                    current.map((item) =>
                                      item.id === workspace.id ? result.workspace : item,
                                    ),
                                  );
                                } catch (err) {
                                  setError(err instanceof Error ? err.message : 'Disable failed');
                                }
                              })();
                            });
                          }}
                        >
                          Disable
                        </button>
                        <button
                          type="button"
                          className="rounded border border-[color:var(--hive-clay)] px-2 py-1 text-xs text-[color:var(--hive-clay)]"
                          onClick={() => {
                            if (
                              !window.confirm(
                                `Revoke workspace "${workspace.name}"? Credentials will stop working.`,
                              )
                            ) {
                              return;
                            }
                            startTransition(() => {
                              void (async () => {
                                try {
                                  const result = await revokeWorkspace(workspace.id);
                                  setWorkspaces((current) =>
                                    current.map((item) =>
                                      item.id === workspace.id ? result.workspace : item,
                                    ),
                                  );
                                  setNotice('Workspace revoked.');
                                } catch (err) {
                                  setError(err instanceof Error ? err.message : 'Revoke failed');
                                }
                              })();
                            });
                          }}
                        >
                          Revoke
                        </button>
                      </div>
                    </div>

                    <div className="mt-3 grid gap-2 text-sm sm:grid-cols-2">
                      {(
                        [
                          'shareContext',
                          'shareFiles',
                          'shareCommands',
                          'allowInboundSync',
                          'shareToProject',
                        ] as const
                      ).map((key) => (
                        <label key={key} className="flex items-center gap-2">
                          <input
                            type="checkbox"
                            checked={workspace.permissions[key]}
                            disabled={workspace.status === 'revoked'}
                            onChange={(event) => {
                              const nextValue = event.target.checked;
                              startTransition(() => {
                                void (async () => {
                                  try {
                                    const result = await updateWorkspacePermissions(workspace.id, {
                                      [key]: nextValue,
                                    });
                                    setWorkspaces((current) =>
                                      current.map((item) =>
                                        item.id === workspace.id ? result.workspace : item,
                                      ),
                                    );
                                    setNotice('Permissions updated.');
                                  } catch (err) {
                                    setError(
                                      err instanceof Error
                                        ? err.message
                                        : 'Permission update failed',
                                    );
                                  }
                                })();
                              });
                            }}
                          />
                          {key}
                        </label>
                      ))}
                    </div>

                    <div className="mt-4 space-y-2 border-t border-[color:var(--hive-line)] pt-3">
                      <div className="flex flex-wrap items-center gap-2">
                        <h5 className="text-sm font-medium text-[color:var(--hive-bone)]">
                          Captured context
                        </h5>
                        <button
                          type="button"
                          className="rounded border px-2 py-1 text-xs"
                          onClick={() => {
                            startTransition(() => {
                              void (async () => {
                                try {
                                  await refreshContext(workspace.id);
                                  setNotice('Context refreshed.');
                                } catch (err) {
                                  setError(
                                    err instanceof Error ? err.message : 'Context load failed',
                                  );
                                }
                              })();
                            });
                          }}
                        >
                          Refresh context
                        </button>
                        <button
                          type="button"
                          className="rounded border px-2 py-1 text-xs"
                          onClick={() => {
                            if (
                              !window.confirm(
                                `Clear all active context for "${workspace.name}"? Credentials stay valid.`,
                              )
                            ) {
                              return;
                            }
                            startTransition(() => {
                              void (async () => {
                                try {
                                  await clearWorkspaceContext(workspace.id);
                                  await refreshContext(workspace.id);
                                  setNotice('Workspace context cleared.');
                                } catch (err) {
                                  setError(err instanceof Error ? err.message : 'Clear failed');
                                }
                              })();
                            });
                          }}
                        >
                          Clear context
                        </button>
                      </div>
                      {syncByWorkspace[workspace.id] ? (
                        <p className="text-xs text-[color:var(--hive-muted)]">
                          Active items: {syncByWorkspace[workspace.id]?.activeItemCount} · Root:{' '}
                          {syncByWorkspace[workspace.id]?.localRootName ?? '—'} · Last sync:{' '}
                          {syncByWorkspace[workspace.id]?.lastSyncAt
                            ? new Date(syncByWorkspace[workspace.id]!.lastSyncAt!).toLocaleString()
                            : 'never'}{' '}
                          · Run: {syncByWorkspace[workspace.id]?.lastSyncRunStatus ?? '—'}
                        </p>
                      ) : (
                        <p className="text-xs text-[color:var(--hive-muted)]">
                          Load sync status to inspect connector captures. Credentials are never
                          shown. Connector disconnect is CLI-only (`hive-connector disconnect`);
                          revoke above is the admin kill switch.
                        </p>
                      )}
                      <ul className="space-y-1 text-xs">
                        {(contextByWorkspace[workspace.id] ?? []).map((item) => (
                          <li
                            key={item.id}
                            className="flex flex-wrap items-center justify-between gap-2 rounded border border-[color:var(--hive-line)] px-2 py-1"
                          >
                            <span>
                              {item.itemType}
                              {item.relativePath ? ` · ${item.relativePath}` : ''} ·{' '}
                              {item.contentHash.slice(0, 12)}…
                            </span>
                            <span className="flex flex-wrap gap-2">
                              {selectedProjectId ? (
                                <button
                                  type="button"
                                  className="underline"
                                  onClick={() => {
                                    startTransition(() => {
                                      void (async () => {
                                        try {
                                          await reshareProjectContext(selectedProjectId, item.id);
                                          setNotice(
                                            'Shared to project (explicit reshare; sticky opt-outs cleared for this item).',
                                          );
                                        } catch (err) {
                                          setError(
                                            err instanceof Error ? err.message : 'Reshare failed',
                                          );
                                        }
                                      })();
                                    });
                                  }}
                                >
                                  Share to project
                                </button>
                              ) : null}
                              <button
                                type="button"
                                className="underline"
                                onClick={() => {
                                  startTransition(() => {
                                    void (async () => {
                                      try {
                                        await deleteContextItem(item.id);
                                        await refreshContext(workspace.id);
                                      } catch (err) {
                                        setError(
                                          err instanceof Error ? err.message : 'Remove item failed',
                                        );
                                      }
                                    })();
                                  });
                                }}
                              >
                                Remove
                              </button>
                            </span>
                          </li>
                        ))}
                      </ul>

                      <div className="mt-3 space-y-2">
                        <h6 className="text-xs font-medium text-[color:var(--hive-bone)]">
                          Lexical search (workspace-local)
                        </h6>
                        <div className="flex flex-wrap gap-2">
                          <input
                            className="min-w-[10rem] flex-1 rounded border px-2 py-1 text-sm"
                            placeholder="Search this workspace"
                            value={workspaceSearchQuery[workspace.id] ?? ''}
                            onChange={(event) =>
                              setWorkspaceSearchQuery((current) => ({
                                ...current,
                                [workspace.id]: event.target.value,
                              }))
                            }
                          />
                          <button
                            type="button"
                            className="rounded border px-2 py-1 text-xs"
                            disabled={Boolean(workspaceSearchLoading[workspace.id])}
                            onClick={() => {
                              setWorkspaceSearchLoading((current) => ({
                                ...current,
                                [workspace.id]: true,
                              }));
                              setWorkspaceSearchError((current) => ({
                                ...current,
                                [workspace.id]: null,
                              }));
                              startTransition(() => {
                                void (async () => {
                                  try {
                                    const result = await searchWorkspaceContext(
                                      workspace.id,
                                      workspaceSearchQuery[workspace.id] ?? '',
                                    );
                                    setWorkspaceSearchResults((current) => ({
                                      ...current,
                                      [workspace.id]: result.results,
                                    }));
                                  } catch (err) {
                                    setWorkspaceSearchResults((current) => ({
                                      ...current,
                                      [workspace.id]: [],
                                    }));
                                    setWorkspaceSearchError((current) => ({
                                      ...current,
                                      [workspace.id]:
                                        err instanceof Error ? err.message : 'Search failed',
                                    }));
                                  } finally {
                                    setWorkspaceSearchLoading((current) => ({
                                      ...current,
                                      [workspace.id]: false,
                                    }));
                                  }
                                })();
                              });
                            }}
                          >
                            Search
                          </button>
                        </div>
                        {workspaceSearchLoading[workspace.id] ? (
                          <p className="text-xs text-[color:var(--hive-muted)]">Searching…</p>
                        ) : null}
                        {workspaceSearchError[workspace.id] ? (
                          <p className="text-xs text-[color:var(--hive-clay)]">
                            {workspaceSearchError[workspace.id]}
                          </p>
                        ) : null}
                        <ul className="space-y-1 text-xs">
                          {(workspaceSearchResults[workspace.id] ?? []).map((item) => (
                            <li
                              key={item.contextItemId}
                              className="rounded border border-[color:var(--hive-line)] px-2 py-1"
                            >
                              {item.relativePath ?? item.itemType} · score {item.score} ·{' '}
                              {item.matchReasons.join(', ')}
                            </li>
                          ))}
                        </ul>
                      </div>
                    </div>
                  </article>
                ))
              )}
            </div>
          </section>
        </div>
      </div>
    </div>
  );
}
