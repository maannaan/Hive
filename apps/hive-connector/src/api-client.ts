import {
  ContextApprovalResponseSchema,
  ContextPreviewResponseSchema,
  ContextSyncResponseSchema,
  DisconnectResponseSchema,
  EnrollWorkspaceResponseSchema,
} from '@hive/contracts';

export class ConnectorApiError extends Error {
  constructor(
    message: string,
    readonly status: number,
  ) {
    super(message);
    this.name = 'ConnectorApiError';
  }
}

async function request(
  baseUrl: string,
  path: string,
  init: RequestInit & { credential?: string } = {},
): Promise<unknown> {
  const headers = new Headers(init.headers);
  headers.set('Accept', 'application/json');
  if (init.body) {
    headers.set('Content-Type', 'application/json');
  }
  if (init.credential) {
    headers.set('Authorization', `Bearer ${init.credential}`);
  }

  const response = await fetch(`${baseUrl}${path}`, {
    method: init.method ?? 'GET',
    headers,
    ...(init.body !== undefined ? { body: init.body } : {}),
  });
  const json: unknown = await response.json().catch(() => ({}));
  if (!response.ok) {
    const message =
      typeof json === 'object' &&
      json &&
      'message' in json &&
      typeof (json as { message: unknown }).message === 'string'
        ? (json as { message: string }).message
        : `Request failed (${response.status})`;
    throw new ConnectorApiError(message, response.status);
  }
  return json;
}

export async function enroll(baseUrl: string, enrollmentCode: string) {
  return EnrollWorkspaceResponseSchema.parse(
    await request(baseUrl, '/api/v1/workspaces/enroll', {
      method: 'POST',
      body: JSON.stringify({ enrollmentCode }),
    }),
  );
}

export async function previewContext(
  baseUrl: string,
  credential: string,
  workspaceId: string,
  body: unknown,
) {
  return ContextPreviewResponseSchema.parse(
    await request(baseUrl, `/api/v1/workspaces/${workspaceId}/context/preview`, {
      method: 'POST',
      credential,
      body: JSON.stringify(body),
    }),
  );
}

export async function approveContext(
  baseUrl: string,
  credential: string,
  workspaceId: string,
  body: unknown,
) {
  return ContextApprovalResponseSchema.parse(
    await request(baseUrl, `/api/v1/workspaces/${workspaceId}/context/approvals`, {
      method: 'POST',
      credential,
      body: JSON.stringify(body),
    }),
  );
}

export async function syncContext(
  baseUrl: string,
  credential: string,
  workspaceId: string,
  body: unknown,
) {
  return ContextSyncResponseSchema.parse(
    await request(baseUrl, `/api/v1/workspaces/${workspaceId}/context/sync`, {
      method: 'POST',
      credential,
      body: JSON.stringify(body),
    }),
  );
}

export async function disconnect(baseUrl: string, credential: string, workspaceId: string) {
  return DisconnectResponseSchema.parse(
    await request(baseUrl, `/api/v1/workspaces/${workspaceId}/context/disconnect`, {
      method: 'POST',
      credential,
    }),
  );
}

export async function heartbeat(baseUrl: string, credential: string, workspaceId: string) {
  await request(baseUrl, `/api/v1/workspaces/${workspaceId}/heartbeat`, {
    method: 'POST',
    credential,
  });
}
