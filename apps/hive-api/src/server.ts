import { loadApiConfig } from '@hive/config';
import { buildApp } from './app.js';

const config = loadApiConfig();
const app = await buildApp({ config });

const shutdown = async (signal: string) => {
  app.log.info({ signal }, 'Shutting down hive-api');
  try {
    await app.close();
    process.exit(0);
  } catch (error) {
    app.log.error({ err: error }, 'Error during shutdown');
    process.exit(1);
  }
};

process.on('SIGTERM', () => void shutdown('SIGTERM'));
process.on('SIGINT', () => void shutdown('SIGINT'));

try {
  await app.listen({ host: config.HIVE_API_HOST, port: config.HIVE_API_PORT });
  app.log.info({ host: config.HIVE_API_HOST, port: config.HIVE_API_PORT }, 'hive-api listening');
} catch (error) {
  app.log.error({ err: error }, 'Failed to start hive-api');
  process.exit(1);
}
