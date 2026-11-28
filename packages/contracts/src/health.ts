import { z } from 'zod';

export const HealthResponseSchema = z.object({
  status: z.literal('ok'),
  service: z.string(),
  timestamp: z.string().datetime(),
});

export type HealthResponse = z.infer<typeof HealthResponseSchema>;

export const ReadyDependencySchema = z.object({
  name: z.string(),
  status: z.enum(['up', 'down']),
  detail: z.string().optional(),
});

export const ReadyResponseSchema = z.object({
  status: z.enum(['ready', 'not_ready']),
  service: z.string(),
  timestamp: z.string().datetime(),
  dependencies: z.array(ReadyDependencySchema),
});

export type ReadyResponse = z.infer<typeof ReadyResponseSchema>;
