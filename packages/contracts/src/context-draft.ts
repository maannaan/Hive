import { z } from 'zod';

export const ActionApprovalResponseSchema = z.object({
  approvalId: z.string().uuid(),
  planId: z.string().uuid(),
  stepId: z.string(),
  capability: z.literal('draft_summary'),
  expiresAt: z.string().datetime(),
});

export const ActionDraftResponseSchema = z.object({
  id: z.string().uuid(),
  approvalId: z.string().uuid(),
  planId: z.string().uuid(),
  stepId: z.string(),
  status: z.enum(['pending', 'written']),
  body: z.string(),
});

export const RequestDraftApprovalSchema = z.object({
  stepId: z.string().regex(/^[a-z0-9-]{1,40}$/),
});

export const WriteDraftRequestSchema = z.object({
  approvalId: z.string().uuid(),
});

export const RevokeApprovalResponseSchema = z.object({
  approvalId: z.string().uuid(),
  planId: z.string().uuid(),
  stepId: z.string(),
  revokedAt: z.string().datetime(),
});

export type ActionApprovalResponse = z.infer<typeof ActionApprovalResponseSchema>;
export type ActionDraftResponse = z.infer<typeof ActionDraftResponseSchema>;
export type RevokeApprovalResponse = z.infer<typeof RevokeApprovalResponseSchema>;
