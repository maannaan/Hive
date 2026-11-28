import { basename } from 'node:path';

export type SecretExcludeReason =
  'filename_denylist' | 'content_secret_pattern' | 'size_limit' | 'scan_error' | 'uncertain';

const FILENAME_DENYLIST = [
  /^\.env($|\.)/i,
  /\.pem$/i,
  /\.key$/i,
  /\.p12$/i,
  /\.pfx$/i,
  /id_rsa$/i,
  /id_ed25519$/i,
  /id_ecdsa$/i,
  /credentials\.json$/i,
  /service[_-]?account.*\.json$/i,
  /secrets?\.(ya?ml|json|toml)$/i,
  /\.npmrc$/i,
  /\.netrc$/i,
  /docker-compose\.override\.ya?ml$/i,
];

/** High-confidence content patterns — fail closed on match. */
const CONTENT_SECRET_PATTERNS: RegExp[] = [
  /-----BEGIN (?:RSA |EC |OPENSSH |DSA )?PRIVATE KEY-----/,
  /AKIA[0-9A-Z]{16}/,
  /(?:api[_-]?key|secret[_-]?key|access[_-]?token)\s*[:=]\s*['"]?[A-Za-z0-9_\-/+=]{16,}/i,
  /ghp_[A-Za-z0-9]{36}/,
  /github_pat_[A-Za-z0-9_]{20,}/,
  /sk-[A-Za-z0-9]{20,}/,
  /xox[baprs]-[A-Za-z0-9-]{10,}/,
];

export const MAX_FILE_BYTES = 256 * 1024;
export const MAX_BATCH_BYTES = 2 * 1024 * 1024;

export function isDeniedFilename(relativePath: string): boolean {
  const name = basename(relativePath);
  return FILENAME_DENYLIST.some((pattern) => pattern.test(name) || pattern.test(relativePath));
}

export function detectContentSecrets(content: string): boolean {
  return CONTENT_SECRET_PATTERNS.some((pattern) => pattern.test(content));
}

export function evaluateFileForUpload(input: {
  relativePath: string;
  byteSize: number;
  content: string | null;
  readError?: boolean;
}): { allowed: true } | { allowed: false; reason: SecretExcludeReason } {
  if (input.readError || input.content === null) {
    return { allowed: false, reason: input.readError ? 'scan_error' : 'uncertain' };
  }
  if (isDeniedFilename(input.relativePath)) {
    return { allowed: false, reason: 'filename_denylist' };
  }
  if (input.byteSize > MAX_FILE_BYTES) {
    return { allowed: false, reason: 'size_limit' };
  }
  try {
    if (detectContentSecrets(input.content)) {
      return { allowed: false, reason: 'content_secret_pattern' };
    }
  } catch {
    return { allowed: false, reason: 'scan_error' };
  }
  return { allowed: true };
}
