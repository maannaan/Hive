import { afterAll, describe, expect, it } from 'vitest';

const runIntegration = process.env.HIVE_INTEGRATION === '1';

describe.runIf(runIntegration)('API to Temporal workflow integration', () => {
  // Lazy imports/config so unit-test runs without DATABASE_URL do not fail collection.
  const setup = async () => {
    const { loadApiConfig } = await import('@hive/config');
    const { buildApp } = await import('./app.js');
    const config = loadApiConfig();
    return buildApp({ config });
  };

  let appPromise: ReturnType<typeof setup> | undefined;

  afterAll(async () => {
    if (!appPromise) return;
    const app = await appPromise;
    await app.close();
  });

  it('starts a demo workflow, persists task, and retrieves completion', async () => {
    appPromise = setup();
    const app = await appPromise;

    const start = await app.inject({
      method: 'POST',
      url: '/api/v1/workflows/demo',
      payload: { taskName: 'integration-demo' },
    });

    expect(start.statusCode).toBe(202);
    const started = start.json() as {
      workflowId: string;
      taskId: string;
    };
    expect(started.workflowId).toBeTruthy();
    expect(started.taskId).toBeTruthy();

    type StatusBody = {
      status: string;
      result?: { taskName: string };
      taskStatus?: string;
    };
    let statusBody: StatusBody | null = null;

    for (let attempt = 0; attempt < 40; attempt += 1) {
      await new Promise((resolve) => setTimeout(resolve, 500));
      const status = await app.inject({
        method: 'GET',
        url: `/api/v1/workflows/${started.workflowId}`,
      });
      expect(status.statusCode).toBe(200);
      statusBody = status.json() as StatusBody;
      if (statusBody.status === 'COMPLETED') {
        break;
      }
    }

    expect(statusBody?.status).toBe('COMPLETED');
    expect(statusBody?.result?.taskName).toBe('integration-demo');
    expect(statusBody?.taskStatus).toBe('succeeded');
  }, 60_000);
});
