export type DependencySource = {
  contextItemId: string;
  relativePath: string | null;
  contentText: string;
};

export type DependencyReference = {
  fromContextItemId: string;
  toContextItemId: string;
};

function isStructuralPath(relativePath: string): boolean {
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
