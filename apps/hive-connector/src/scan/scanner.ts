import { createHash } from 'node:crypto';
import { basename } from 'node:path';
import type { ContextItemType } from '@hive/domain';
import { captureGitStatus } from './git.js';
import {
  evaluateFileForUpload,
  MAX_BATCH_BYTES,
  MAX_FILE_BYTES,
  type SecretExcludeReason,
} from './secrets.js';
import { readWorkspaceTextFile, resolveWorkspaceRoot, walkWorkspaceFiles } from './paths.js';

export type ScannedItem = {
  itemType: ContextItemType;
  relativePath: string | null;
  contentHash: string;
  mimeOrKind?: string;
  byteSize?: number;
  contentText?: string;
};

export type ScanResult = {
  scanComplete: true;
  localRootName: string;
  items: ScannedItem[];
  excluded: Array<{ relativePath: string; reason: SecretExcludeReason | string }>;
  gitSkippedReason?: string;
};

const DOCUMENT_EXTENSIONS = new Set(['.md', '.txt', '.rst']);
const CONFIG_EXTENSIONS = new Set(['.json', '.yaml', '.yml', '.toml', '.ini', '.cfg', '.conf']);

function hashContent(content: string): string {
  return createHash('sha256').update(content).digest('hex');
}

function extensionOf(path: string): string {
  const idx = path.lastIndexOf('.');
  return idx >= 0 ? path.slice(idx).toLowerCase() : '';
}

export async function scanWorkspace(rootInput: string): Promise<ScanResult> {
  const root = await resolveWorkspaceRoot(rootInput);
  const localRootName = basename(root);
  const excluded: ScanResult['excluded'] = [];
  const items: ScannedItem[] = [];
  let batchBytes = 0;

  const metadataPayload = JSON.stringify({ localRootName, scannedAt: new Date().toISOString() });
  items.push({
    itemType: 'workspace_metadata',
    relativePath: null,
    contentHash: hashContent(metadataPayload),
    mimeOrKind: 'application/json',
    byteSize: Buffer.byteLength(metadataPayload),
    contentText: metadataPayload,
  });

  const files = await walkWorkspaceFiles(root);
  const inventoryPayload = JSON.stringify({ files });
  items.push({
    itemType: 'file_inventory',
    relativePath: null,
    contentHash: hashContent(inventoryPayload),
    mimeOrKind: 'application/json',
    byteSize: Buffer.byteLength(inventoryPayload),
    contentText: inventoryPayload,
  });

  const git = await captureGitStatus(root);
  if (git.ok) {
    const gitPayload = JSON.stringify({ branch: git.branch, status: git.statusPorcelain });
    items.push({
      itemType: 'git_status',
      relativePath: null,
      contentHash: hashContent(gitPayload),
      mimeOrKind: 'application/json',
      byteSize: Buffer.byteLength(gitPayload),
      contentText: gitPayload,
    });
  }

  for (const relativePath of files) {
    const ext = extensionOf(relativePath);
    let itemType: ContextItemType | null = null;
    if (DOCUMENT_EXTENSIONS.has(ext)) itemType = 'document';
    else if (CONFIG_EXTENSIONS.has(ext)) itemType = 'config';
    else continue;

    const read = await readWorkspaceTextFile(root, relativePath, MAX_FILE_BYTES);
    if ('error' in read) {
      excluded.push({ relativePath, reason: 'scan_error' });
      continue;
    }

    const verdict = evaluateFileForUpload({
      relativePath,
      byteSize: read.byteSize,
      content: read.content,
    });
    if (!verdict.allowed) {
      excluded.push({ relativePath, reason: verdict.reason });
      continue;
    }
    if (batchBytes + read.byteSize > MAX_BATCH_BYTES) {
      excluded.push({ relativePath, reason: 'size_limit' });
      continue;
    }
    batchBytes += read.byteSize;
    items.push({
      itemType,
      relativePath,
      contentHash: hashContent(read.content),
      mimeOrKind: itemType === 'document' ? 'text/plain' : 'application/json',
      byteSize: read.byteSize,
      contentText: read.content,
    });
  }

  return {
    scanComplete: true,
    localRootName,
    items,
    excluded,
    ...(git.ok ? {} : { gitSkippedReason: git.reason }),
  };
}
