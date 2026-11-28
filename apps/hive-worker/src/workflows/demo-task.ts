import { proxyActivities } from '@temporalio/workflow';
import type * as activities from '../activities.js';

const { completeDemoTask } = proxyActivities<typeof activities>({
  startToCloseTimeout: '1 minute',
  retry: {
    maximumAttempts: 3,
  },
});

export async function demoTaskWorkflow(input: { taskName: string; taskId: string }): Promise<{
  taskName: string;
  completedAt: string;
  message: string;
}> {
  // Deterministic orchestration only — no Date/Math.random/IO here beyond activity proxies.
  return completeDemoTask(input);
}
