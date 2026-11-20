/**
 * Cache key of a free section's tips. It includes content_version, which every publication or
 * cancellation increments (M2), so the next read misses the cache at once.
 */
export function tipsCacheKey(slug: string, limit: number, contentVersion: number): string[] {
  return ['tips', slug, String(limit), `v${String(contentVersion)}`];
}
