import { z } from 'zod';

export const RegisterRequestSchema = z.object({
  email: z.string().trim().email().max(320),
  displayName: z.string().trim().min(1).max(120),
  password: z.string().min(10).max(200),
});

export type RegisterRequest = z.infer<typeof RegisterRequestSchema>;

export const LoginRequestSchema = z.object({
  email: z.string().trim().email().max(320),
  password: z.string().min(1).max(200),
});

export type LoginRequest = z.infer<typeof LoginRequestSchema>;

export const UserSchema = z.object({
  id: z.string().uuid(),
  email: z.string().email(),
  displayName: z.string(),
  createdAt: z.string().datetime(),
});

export const AuthTokenResponseSchema = z.object({
  user: UserSchema,
  token: z.string().min(1),
  tokenType: z.literal('Bearer'),
});

export type AuthTokenResponse = z.infer<typeof AuthTokenResponseSchema>;

export const MeResponseSchema = z.object({
  user: UserSchema,
});

export const AccountExportResponseSchema = z.object({
  exportedAt: z.string().datetime(),
  user: UserSchema,
  memberships: z.object({
    organizations: z.array(
      z.object({
        organizationId: z.string().uuid(),
        organizationName: z.string(),
        role: z.enum(['owner', 'admin', 'member']),
      }),
    ),
    projects: z.array(
      z.object({
        projectId: z.string().uuid(),
        projectName: z.string(),
        organizationId: z.string().uuid(),
        role: z.enum(['owner', 'admin', 'member']),
      }),
    ),
  }),
  ownedProjects: z.array(
    z.object({
      id: z.string().uuid(),
      organizationId: z.string().uuid(),
      name: z.string(),
      description: z.string().nullable(),
      createdAt: z.string().datetime(),
    }),
  ),
});

export const DeleteAccountResponseSchema = z.object({
  deleted: z.literal(true),
  userId: z.string().uuid(),
});

export type AccountExportResponse = z.infer<typeof AccountExportResponseSchema>;
export type DeleteAccountResponse = z.infer<typeof DeleteAccountResponseSchema>;
