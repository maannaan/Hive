import { z } from 'zod';

export const RefreshDependenciesResponseSchema = z.object({
  edgeCount: z.number().int().nonnegative(),
});

export const DependencyImpactQuerySchema = z.object({
  contextItemId: z.string().uuid(),
});

export const DependencyImpactResponseSchema = z.object({
  contextItemId: z.string().uuid(),
  dependents: z.array(
    z.object({
      contextItemId: z.string().uuid(),
      label: z.string(),
      depth: z.number().int().positive().max(5),
    }),
  ),
});
