import { z } from 'zod';

const LogLevelSchema = z.enum(['fatal', 'error', 'warn', 'info', 'debug', 'trace', 'silent']);

const SharedEnvSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  LOG_LEVEL: LogLevelSchema.default('info'),
  DATABASE_URL: z.string().min(1),
  TEMPORAL_ADDRESS: z.string().min(1).default('localhost:7233'),
  TEMPORAL_NAMESPACE: z.string().min(1).default('default'),
  TEMPORAL_TASK_QUEUE: z.string().min(1).default('hive-demo'),
});

export const ApiConfigSchema = SharedEnvSchema.extend({
  HIVE_API_HOST: z.string().default('0.0.0.0'),
  HIVE_API_PORT: z.coerce.number().int().positive().default(3010),
  HIVE_ANSWER_MODEL_URL: z.string().url().optional(),
  HIVE_ANSWER_MODEL_API_KEY: z.string().min(1).optional(),
  HIVE_TRUST_PROXY_CIDRS: z.string().optional(),
});

export type ApiConfig = z.infer<typeof ApiConfigSchema>;

export const WorkerConfigSchema = SharedEnvSchema;

export type WorkerConfig = z.infer<typeof WorkerConfigSchema>;

export const EyeConfigSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  NEXT_PUBLIC_HIVE_API_URL: z.string().url().default('http://localhost:3010'),
});

export type EyeConfig = z.infer<typeof EyeConfigSchema>;

export const ConnectorConfigSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  LOG_LEVEL: LogLevelSchema.default('info'),
  HIVE_API_URL: z.string().url().default('http://localhost:3010'),
  HIVE_CONNECTOR_HOME: z.string().optional(),
});

export type ConnectorConfig = z.infer<typeof ConnectorConfigSchema>;

function readEnv(source: NodeJS.ProcessEnv = process.env): Record<string, string | undefined> {
  return { ...source };
}

export function loadApiConfig(source: NodeJS.ProcessEnv = process.env): ApiConfig {
  const env = readEnv(source);
  if (env.HIVE_ANSWER_MODEL_URL === '') delete env.HIVE_ANSWER_MODEL_URL;
  if (env.HIVE_ANSWER_MODEL_API_KEY === '') delete env.HIVE_ANSWER_MODEL_API_KEY;
  return ApiConfigSchema.parse(env);
}

export function loadWorkerConfig(source: NodeJS.ProcessEnv = process.env): WorkerConfig {
  return WorkerConfigSchema.parse(readEnv(source));
}

export function loadEyeConfig(source: NodeJS.ProcessEnv = process.env): EyeConfig {
  return EyeConfigSchema.parse(readEnv(source));
}

export function loadConnectorConfig(source: NodeJS.ProcessEnv = process.env): ConnectorConfig {
  return ConnectorConfigSchema.parse(readEnv(source));
}
