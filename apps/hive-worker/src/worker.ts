import { NativeConnection, Worker } from '@temporalio/worker';
import { fileURLToPath } from 'node:url';
import { loadWorkerConfig } from '@hive/config';
import { createLogger } from '@hive/observability';
import * as activities from './activities.js';

const config = loadWorkerConfig();
const logger = createLogger({ service: 'hive-worker', level: config.LOG_LEVEL });

function resolveWorkflowsPath(): string {
  const isCompiled = import.meta.url.includes('/dist/');
  return fileURLToPath(
    new URL(isCompiled ? './workflows/index.js' : './workflows/index.ts', import.meta.url),
  );
}

async function main(): Promise<void> {
  const connection = await NativeConnection.connect({
    address: config.TEMPORAL_ADDRESS,
  });

  const workflowsPath = resolveWorkflowsPath();

  const worker = await Worker.create({
    connection,
    namespace: config.TEMPORAL_NAMESPACE,
    taskQueue: config.TEMPORAL_TASK_QUEUE,
    workflowsPath,
    activities,
  });

  logger.info(
    {
      address: config.TEMPORAL_ADDRESS,
      namespace: config.TEMPORAL_NAMESPACE,
      taskQueue: config.TEMPORAL_TASK_QUEUE,
      workflowsPath,
    },
    'hive-worker starting',
  );

  const shutdown = async (signal: string) => {
    logger.info({ signal }, 'Shutting down hive-worker');
    worker.shutdown();
  };

  process.on('SIGTERM', () => void shutdown('SIGTERM'));
  process.on('SIGINT', () => void shutdown('SIGINT'));

  await worker.run();
  await connection.close();
  logger.info('hive-worker stopped');
}

main().catch((error) => {
  logger.error({ err: error }, 'hive-worker failed');
  process.exit(1);
});
