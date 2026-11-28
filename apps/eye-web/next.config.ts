import path from 'node:path';
import { fileURLToPath } from 'node:url';
import type { NextConfig } from 'next';

const appDir = path.dirname(fileURLToPath(import.meta.url));

const nextConfig: NextConfig = {
  transpilePackages: ['@hive/contracts'],
  reactStrictMode: true,
  // Keep tracing rooted in this monorepo (ignore parent lockfiles outside Hive).
  outputFileTracingRoot: path.join(appDir, '../..'),
};

export default nextConfig;
