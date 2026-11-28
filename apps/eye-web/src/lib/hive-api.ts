import { HealthResponseSchema, type HealthResponse } from '@hive/contracts';

export function getHiveApiUrl(): string {
  return process.env.NEXT_PUBLIC_HIVE_API_URL ?? 'http://localhost:3010';
}

export async function fetchHiveHealth(signal?: AbortSignal): Promise<HealthResponse> {
  const response = await fetch(`${getHiveApiUrl()}/api/v1/health`, {
    method: 'GET',
    headers: { Accept: 'application/json' },
    cache: 'no-store',
    ...(signal ? { signal } : {}),
  });

  if (!response.ok) {
    throw new Error(`Hive API health check failed with status ${response.status}`);
  }

  const json: unknown = await response.json();
  return HealthResponseSchema.parse(json);
}
