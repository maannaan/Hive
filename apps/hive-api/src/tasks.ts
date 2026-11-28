import { randomUUID } from 'node:crypto';
import { eq } from 'drizzle-orm';
import type { Database } from '@hive/database';
import { organizations, projects, taskEvents, tasks } from '@hive/database';
import { assertNonEmptyName, assertValidTaskTransition, type TaskStatus } from '@hive/domain';

const DEMO_ORG_NAME = 'Hive Demo Organization';
const DEMO_PROJECT_NAME = 'Hive Demo Project';

async function ensureDemoProject(db: Database): Promise<string> {
  const existing = await db.select().from(projects).limit(1);
  const first = existing[0];
  if (first) {
    return first.id;
  }

  const [org] = await db
    .insert(organizations)
    .values({ name: DEMO_ORG_NAME })
    .returning({ id: organizations.id });

  if (!org) {
    throw new Error('Failed to create demo organization');
  }

  const [project] = await db
    .insert(projects)
    .values({
      organizationId: org.id,
      name: DEMO_PROJECT_NAME,
      description: 'Default project for Milestone 0 demo workflows',
    })
    .returning({ id: projects.id });

  if (!project) {
    throw new Error('Failed to create demo project');
  }

  return project.id;
}

export async function createQueuedTask(params: {
  db: Database;
  taskName: string;
  projectId?: string | undefined;
  workspaceId?: string | undefined;
  workflowId: string;
}): Promise<{ taskId: string }> {
  assertNonEmptyName(params.taskName, 'taskName');

  const projectId = params.projectId ?? (await ensureDemoProject(params.db));
  const taskId = randomUUID();

  await params.db.insert(tasks).values({
    id: taskId,
    projectId,
    ...(params.workspaceId !== undefined ? { workspaceId: params.workspaceId } : {}),
    name: params.taskName,
    status: 'queued',
    temporalWorkflowId: params.workflowId,
  });

  await params.db.insert(taskEvents).values({
    taskId,
    type: 'task.queued',
    payload: {
      workflowId: params.workflowId,
      taskName: params.taskName,
    },
  });

  return { taskId };
}

export async function updateTaskStatus(params: {
  db: Database;
  taskId: string;
  from: TaskStatus;
  to: TaskStatus;
  eventType: string;
  payload?: Record<string, unknown>;
}): Promise<void> {
  assertValidTaskTransition(params.from, params.to);

  await params.db
    .update(tasks)
    .set({ status: params.to, updatedAt: new Date() })
    .where(eq(tasks.id, params.taskId));

  await params.db.insert(taskEvents).values({
    taskId: params.taskId,
    type: params.eventType,
    payload: params.payload ?? {},
  });
}

export async function findTaskByWorkflowId(db: Database, workflowId: string) {
  const rows = await db
    .select()
    .from(tasks)
    .where(eq(tasks.temporalWorkflowId, workflowId))
    .limit(1);
  return rows[0] ?? null;
}
