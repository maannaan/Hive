export interface DemoTaskInput {
  taskName: string;
  taskId: string;
}

export interface DemoTaskResult {
  taskName: string;
  completedAt: string;
  message: string;
}

/** External I/O and side effects belong in activities, not workflows. */
export async function completeDemoTask(input: DemoTaskInput): Promise<DemoTaskResult> {
  // Simulated bounded work; no shell, tools, or model calls.
  await new Promise((resolve) => setTimeout(resolve, 25));
  return {
    taskName: input.taskName,
    completedAt: new Date().toISOString(),
    message: `Completed demo task "${input.taskName}"`,
  };
}
