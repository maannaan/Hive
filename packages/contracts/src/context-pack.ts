import { z } from 'zod';
import { ContextItemTypeSchema } from './context.js';
import { ContextEvidenceScopeSchema } from './evidence.js';

/** Versioned context pack contract identifier. */
export const CONTEXT_PACK_SCHEMA_VERSION = 'context_pack.v1' as const;

export const ContextPackOmissionReasonSchema = z.enum([
  'duplicate',
  'unavailable',
  'content_not_exposed',
  'content_changed',
  'bounds_exceeded',
  'scope_mismatch',
]);

export const ContextPackEvidenceRefSchema = z.object({
  contextItemId: z.string().uuid(),
  scope: ContextEvidenceScopeSchema,
  shareId: z.string().uuid().optional(),
});

export const ContextPackEvidenceInputSchema = z.object({
  evidenceRef: ContextPackEvidenceRefSchema,
  expectedContentHash: z.string().min(16).max(128).optional(),
});

/**
 * Project assemble: project_shared only; shareId required; max 10 refs.
 */
export const ProjectContextAssembleRequestSchema = z.object({
  evidence: z
    .array(
      ContextPackEvidenceInputSchema.superRefine((entry, ctx) => {
        if (entry.evidenceRef.scope !== 'project_shared') {
          ctx.addIssue({
            code: z.ZodIssueCode.custom,
            message: 'Project assemble requires scope project_shared',
            path: ['evidenceRef', 'scope'],
          });
        }
        if (!entry.evidenceRef.shareId) {
          ctx.addIssue({
            code: z.ZodIssueCode.custom,
            message: 'shareId is required for project_shared evidence',
            path: ['evidenceRef', 'shareId'],
          });
        }
      }),
    )
    .min(1)
    .max(10),
});

/**
 * Workspace assemble: workspace_local only; shareId forbidden; max 10 refs.
 */
export const WorkspaceContextAssembleRequestSchema = z.object({
  evidence: z
    .array(
      ContextPackEvidenceInputSchema.superRefine((entry, ctx) => {
        if (entry.evidenceRef.scope !== 'workspace_local') {
          ctx.addIssue({
            code: z.ZodIssueCode.custom,
            message: 'Workspace assemble requires scope workspace_local',
            path: ['evidenceRef', 'scope'],
          });
        }
        if (entry.evidenceRef.shareId !== undefined) {
          ctx.addIssue({
            code: z.ZodIssueCode.custom,
            message: 'shareId is not allowed for workspace_local evidence',
            path: ['evidenceRef', 'shareId'],
          });
        }
      }),
    )
    .min(1)
    .max(10),
});

export const ContextPackProvenanceSchema = z.object({
  projectId: z.string().uuid(),
  workspaceId: z.string().uuid(),
  workspaceName: z.string(),
  itemType: ContextItemTypeSchema,
  relativePath: z.string().nullable(),
  contentHash: z.string(),
});

export const ContextPackIncludedItemSchema = z.object({
  evidenceRef: ContextPackEvidenceRefSchema,
  provenance: ContextPackProvenanceSchema,
  title: z.string().nullable(),
  contentText: z.string(),
  contentChars: z.number().int().nonnegative(),
});

export const ContextPackOmittedItemSchema = z.object({
  evidenceRef: ContextPackEvidenceRefSchema,
  reason: ContextPackOmissionReasonSchema,
});

export const ContextPackBoundsSchema = z.object({
  maxItems: z.literal(10),
  maxCharsPerItem: z.literal(4096),
  maxTotalChars: z.literal(16384),
  charCounting: z.literal('js_string_length_utf16'),
});

export const ContextPackStatsSchema = z.object({
  requested: z.number().int().nonnegative(),
  included: z.number().int().nonnegative(),
  omitted: z.number().int().nonnegative(),
  totalContentChars: z.number().int().nonnegative(),
});

export const ContextPackResponseSchema = z.object({
  schemaVersion: z.literal(CONTEXT_PACK_SCHEMA_VERSION),
  included: z.array(ContextPackIncludedItemSchema),
  omitted: z.array(ContextPackOmittedItemSchema),
  bounds: ContextPackBoundsSchema,
  stats: ContextPackStatsSchema,
});

export type ContextPackEvidenceInput = z.infer<typeof ContextPackEvidenceInputSchema>;
export type ProjectContextAssembleRequest = z.infer<typeof ProjectContextAssembleRequestSchema>;
export type WorkspaceContextAssembleRequest = z.infer<typeof WorkspaceContextAssembleRequestSchema>;
export type ContextPackResponse = z.infer<typeof ContextPackResponseSchema>;
