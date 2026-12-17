export type DependencySource = {
  contextItemId: string;
  relativePath: string | null;
  contentText: string;
};

export type DependencyReference = {
  fromContextItemId: string;
  toContextItemId: string;
};

function hasControlCharacter(value: string): boolean {
  for (let i = 0; i < value.length; i += 1) {
    const code = value.charCodeAt(i);
    if (code <= 0x1f || code === 0x7f) return true;
  }
  return false;
}

function hasValidSegments(value: string): boolean {
  if (!value) return false;
  if (hasControlCharacter(value)) return false;
  if (value.startsWith('/') || value.includes('\\')) return false;
  if (/^[a-zA-Z]:[/\\]?/.test(value)) return false;
  const segments = value.split('/');
  if (segments.some((segment) => segment === '' || segment === '.' || segment === '..')) {
    return false;
  }
  return true;
}

export function isSafeRelativePath(relativePath: string): boolean {
  if (!relativePath || relativePath.normalize('NFC') !== relativePath) return false;
  if (!hasValidSegments(relativePath)) return false;

  // Reject single- or double-encoded traversal/separators (e.g. %2e%2e, %252e%252e, %2f, %5c).
  if (/%(?:2e|2f|5c|00|25)/i.test(relativePath)) {
    let current = relativePath;
    for (let pass = 0; pass < 2; pass += 1) {
      let decoded: string;
      try {
        decoded = decodeURIComponent(current);
      } catch {
        return false;
      }
      if (decoded !== current && !hasValidSegments(decoded)) {
        return false;
      }
      current = decoded;
    }
  }

  return true;
}

function isStructuralPath(relativePath: string): boolean {
  if (!isSafeRelativePath(relativePath)) return false;
  return relativePath.includes('/') || relativePath.includes('.');
}

function contentContainsPath(content: string, relativePath: string): boolean {
  const escaped = relativePath.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  return new RegExp(`(?:^|[^\\w./-])${escaped}(?:$|[^\\w/-])`).test(content);
}

/**
 * A dependency is an exact relative path written in another authorized item.
 * A shared word, without that path, is not a dependency.
 */
export function dependencyReferences(items: readonly DependencySource[]): DependencyReference[] {
  const targets = items.filter(
    (item): item is DependencySource & { relativePath: string } =>
      typeof item.relativePath === 'string' && isStructuralPath(item.relativePath),
  );
  const edges: DependencyReference[] = [];
  for (const source of items) {
    for (const target of targets) {
      if (source.contextItemId === target.contextItemId) continue;
      if (!contentContainsPath(source.contentText, target.relativePath)) continue;
      edges.push({
        fromContextItemId: source.contextItemId,
        toContextItemId: target.contextItemId,
      });
    }
  }
  return edges;
}
