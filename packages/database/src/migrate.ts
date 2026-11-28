import { migrate } from 'drizzle-orm/postgres-js/migrator';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createDatabaseClient } from './client.js';

const connectionString = process.env.DATABASE_URL;
if (!connectionString) {
  console.error('DATABASE_URL is required to run migrations');
  process.exit(1);
}

const here = path.dirname(fileURLToPath(import.meta.url));
const migrationsFolder = path.resolve(here, '../drizzle');

const client = createDatabaseClient(connectionString);

try {
  await migrate(client.db, { migrationsFolder });
  console.log('Migrations applied successfully');
} catch (error) {
  console.error('Migration failed', error);
  process.exitCode = 1;
} finally {
  await client.close();
}
