import type { RepoIdentity } from '../../cache/index.js';
import { ShardedCache } from '../../cache/index.js';
import type {
  CachedPRInfo,
  Confidence,
  GitExecOptions,
  PlatformAdapter,
} from '../../types/index.js';
import { findPatchIdMatch } from '../patch-id/index.js';

import { resolveLocalPR } from './local-rules/resolve-local-pr.js';
import type { PRLookupResult, ResolvedVia } from './types/pr-lookup-result.js';

const cacheRegistry = new Map<string, ShardedCache<CachedPRInfo>>();

function repoKey(repoId: RepoIdentity): string {
  return `${repoId.host}/${repoId.owner}/${repoId.repo}`;
}

function getCache(
  repoId?: RepoIdentity,
  noCache?: boolean,
): ShardedCache<CachedPRInfo> {
  if (noCache) {
    return new ShardedCache<CachedPRInfo>('pr-v2', { repoId, enabled: false });
  }
  const key = repoKey(
    repoId ?? { host: '_local', owner: '_', repo: '_default' },
  );
  let cache = cacheRegistry.get(key);
  if (!cache) {
    cache = new ShardedCache<CachedPRInfo>('pr-v2', { repoId });
    cacheRegistry.set(key, cache);
  }
  return cache;
}

function toCachedPR(pr: PRLookupResult): CachedPRInfo {
  return {
    number: pr.number,
    title: pr.title,
    author: pr.author,
    url: pr.url,
    mergeCommit: pr.mergeCommit,
    baseBranch: pr.baseBranch,
    mergedAt: pr.mergedAt ? new Date(pr.mergedAt).getTime() : undefined,
    resolvedVia: pr.resolvedVia,
    confidence: pr.confidence,
    refusedByOwnerCheck: pr.refusedByOwnerCheck,
  };
}

function fromCachedPR(cached: CachedPRInfo): PRLookupResult {
  let mergedAt: string | undefined;
  if (cached.mergedAt != null) {
    // Handle both number (new format) and string (legacy ISO format) for backward compatibility
    mergedAt =
      typeof cached.mergedAt === 'number'
        ? new Date(cached.mergedAt).toISOString()
        : String(cached.mergedAt);
  }
  const resolvedVia =
    (cached.resolvedVia as ResolvedVia) ?? (cached.url ? 'api' : 'message');
  return {
    number: cached.number,
    title: cached.title,
    author: cached.author,
    url: cached.url,
    mergeCommit: cached.mergeCommit,
    baseBranch: cached.baseBranch,
    mergedAt,
    // Preserve original resolvedVia; fallback to url heuristic for legacy cache entries
    resolvedVia,
    confidence:
      (cached.confidence as Confidence | undefined) ??
      (resolvedVia === 'api' || resolvedVia === 'ancestry'
        ? 'exact'
        : 'heuristic'),
    refusedByOwnerCheck: cached.refusedByOwnerCheck,
  };
}

export interface PRLookupOptions extends GitExecOptions {
  noCache?: boolean;
  /** Return cached results only — skip all fallback strategies */
  cacheOnly?: boolean;
  deep?: boolean;
  repoId?: RepoIdentity;
  /** Skip Strategy 4 (patch-id scan) — set automatically for partial clone environments */
  skipPatchIdScan?: boolean;
  /** Platform type for platform-aware merge message parsing */
  platform?: string;
  /** Remote whose HEAD is the preferred base for ancestry (default `origin`) */
  remote?: string;
}

const DEEP_SCAN_DEPTH = 2000;
const MAX_RECURSION_DEPTH = 2;

/**
 * Multi-strategy PR lookup pipeline:
 *   Strategy 1: Cache
 *   Strategy 2: API direct (ground truth — Level 2)
 *   Strategy 3: Local rules (L3g): GitHub-committed `(#N)`, own merge subject,
 *               merge chain from the ancestry graph, unconfirmed fallbacks
 *   Strategy 4: Patch-ID matching + recursion (last resort)
 */
export async function lookupPR(
  commitSha: string,
  adapter: PlatformAdapter | null,
  options?: PRLookupOptions,
  /** @internal recursion depth tracker — do not set from external callers */
  _recursionDepth = 0,
): Promise<PRLookupResult | null> {
  const cache = getCache(
    options?.repoId,
    options?.cacheOnly ? false : options?.noCache,
  );
  const cached = await cache.get(commitSha);
  if (cached) return fromCachedPR(cached);
  if (options?.cacheOnly) return null;

  // Strategy 2: API direct lookup (ground truth — try first at Level 2)
  if (adapter) {
    const directPR = await adapter.getPRForCommit(commitSha);
    if (directPR?.mergedAt) {
      const result: PRLookupResult = {
        ...directPR,
        resolvedVia: 'api',
        confidence: 'exact',
      };
      await cache.set(commitSha, toCachedPR(result));
      return result;
    }
  }

  const local = await resolveLocalPR(commitSha, adapter, {
    exec: {
      cwd: options?.cwd,
      timeout: options?.timeout,
      warnings: options?.warnings,
    },
    remote: options?.remote ?? 'origin',
    repoId: options?.repoId,
    platform: options?.platform,
    deep: Boolean(options?.deep),
  });
  if (local.answer) {
    await cache.set(commitSha, toCachedPR(local.answer));
    return local.answer;
  }

  // Strategy 4: Patch-ID matching (expensive — streams full log through patch-id)
  // Skip when: partial clone, max recursion depth, or a merge chain carried the commit.
  // In deep mode, always attempt patch-id for maximum coverage.
  if (
    !options?.skipPatchIdScan &&
    _recursionDepth < MAX_RECURSION_DEPTH &&
    (local.chainEmpty || options?.deep)
  ) {
    const patchIdMatch = await findPatchIdMatch(commitSha, {
      ...options,
      scanDepth: options?.deep ? DEEP_SCAN_DEPTH : undefined,
    });
    if (patchIdMatch) {
      const result = await lookupPR(
        patchIdMatch.matchedSha,
        adapter,
        options,
        _recursionDepth + 1,
      );
      if (result) {
        await cache.set(commitSha, toCachedPR(result));
        return result;
      }
    }
  }

  // Deep mode: an unconfirmed local answer outranks nothing once patch-id found nothing.
  if (local.deferred) {
    await cache.set(commitSha, toCachedPR(local.deferred));
    return local.deferred;
  }

  return null;
}

export function resetPRCache(): void {
  cacheRegistry.clear();
}
