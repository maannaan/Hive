import { Connection, Client } from '@temporalio/client';
import type { ApiConfig } from '@hive/config';

export async function createTemporalClient(config: ApiConfig): Promise<Client> {
  const connection = await Connection.connect({
    address: config.TEMPORAL_ADDRESS,
  });
  return new Client({
    connection,
    namespace: config.TEMPORAL_NAMESPACE,
  });
}

export async function checkTemporalHealth(
  config: ApiConfig,
): Promise<{ ok: boolean; detail?: string }> {
  try {
    const connection = await Connection.connect({
      address: config.TEMPORAL_ADDRESS,
    });
    try {
      const client = new Client({
        connection,
        namespace: config.TEMPORAL_NAMESPACE,
      });
      await client.workflowService.getSystemInfo({});
      return { ok: true };
    } finally {
      await connection.close();
    }
  } catch (error) {
    return {
      ok: false,
      detail: error instanceof Error ? error.message : 'temporal unavailable',
    };
  }
}
