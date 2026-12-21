import { beforeEach, describe, expect, it, vi } from 'vitest';

import { LineLoreError, LineLoreErrorCode } from '@/errors/errors.js';
import { gitExec } from '@/git/executor/executor.js';
import { findPatchIdMatch } from '@/core/patch-id/index.js';
import type { CachedPRInfo, PRInfo, PlatformAdapter } from '@/types/index.js';

import { lookupPR, resetPRCache } from '../pr-lookup.js';

const mockStore = new Map<string, unknown>();
/** Namespace passed to each `ShardedCache` the code under test constructs. */
const cacheNamespaces: string[] = [];

vi.mock('@/git/executor/executor.js', () => ({
  gitExec: vi.fn(),
}));

vi.mock('@/cache/sharded-cache.js', () => ({
  ShardedCache: class {
    constructor(namespace: string) {
      cacheNamespaces.push(namespace);
    }
    get(key: string) {
      return Promise.resolve(mockStore.get(key) ?? null);
    }
    set(key: string, value: unknown) {
      mockStore.set(key, value);
      return Promise.resolve();
    }
  },
  cleanupLegacyCache: () => Promise.resolve(),
}));

vi.mock('@/core/patch-id/index.js', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/core/patch-id/index.js')>()),
  findPatchIdMatch: vi.fn().mockResolvedValue(null),
}));

vi.mock('execa', () => ({
  execa: vi.fn().mockRejectedValue(new Error('no patch-id in test')),
}));

const mockGitExec = gitExec as ReturnType<typeof vi.fn>;
const mockFindPatchIdMatch = findPatchIdMatch as ReturnType<typeof vi.fn>;

const gitResult = (stdout: string, exitCode = 0) => ({
  stdout,
  stderr: '',
  exitCode,
});

/** `git log -1 --format=%P%x1f%s%x1f%cn%x1f%ce` output. */
function commitFacts(subject: string, committer = 'Dev', email = 'dev@example.com') {
  return `${'p'.padEnd(40, '0')}\x1f${subject}\x1f${committer}\x1f${email}`;
}

/** One `git log --ancestry-path --format=%H%x1f%P%x1f%s` line. */
function graphLine(sha: string, parents: string[], subject: string) {
  return `${sha}\x1f${parents.join(' ')}\x1f${subject}\n`;
}

interface LocalGit {
  facts?: string;
  graph?: string;
  /** `merge-base --is-ancestor <sha> refs/remotes/origin/HEAD` succeeds */
  remoteHeadContains?: boolean;
  /** `merge-base --is-ancestor <sha> HEAD` succeeds */
  headContains?: boolean;
  /** the ancestry-graph read rejects, as on a timeout */
  graphFails?: boolean;
}

/** Answer the three git reads of the local rules by command, not by call order. */
function mockLocalGit(fixture: LocalGit = {}) {
  mockGitExec.mockImplementation(async (args: string[]) => {
    if (args[0] === 'merge-base') {
      const contains =
        args[3] === 'HEAD' ? fixture.headContains : fixture.remoteHeadContains;
      return gitResult('', contains ? 0 : 1);
    }
    if (args[0] === 'log' && args[1] === '-1') {
      return gitResult(fixture.facts ?? commitFacts('chore: nothing'));
    }
    if (fixture.graphFails) {
      throw new LineLoreError(LineLoreErrorCode.GIT_TIMEOUT, 'graph read timed out');
    }
    return gitResult(fixture.graph ?? '');
  });
}

function createMockAdapter(prInfo: PRInfo | null): PlatformAdapter {
  return {
    platform: 'github',
    checkAuth: vi.fn(),
    getPRForCommit: vi.fn().mockResolvedValue(prInfo),
    getPRCommits: vi.fn().mockResolvedValue([]),
    getLinkedIssues: vi.fn().mockResolvedValue([]),
    getLinkedPRs: vi.fn().mockResolvedValue([]),
    getRateLimit: vi.fn(),
  };
}

describe('lookupPR', () => {
  beforeEach(() => {
    mockGitExec.mockReset();
    mockFindPatchIdMatch.mockClear();
    mockStore.clear();
    resetPRCache();
  });

  describe('cache timestamp convention', () => {
    it('stores mergedAt as numeric timestamp and round-trips to ISO string', async () => {
      const commitSha = 'aaa111'.padEnd(40, '0');
      const isoDate = '2024-01-15T10:00:00.000Z';
      const prInfo: PRInfo = {
        number: 42,
        title: 'Test PR',
        author: 'user',
        url: 'https://github.com/org/repo/pull/42',
        mergeCommit: 'merge'.padEnd(40, '0'),
        baseBranch: 'main',
        mergedAt: isoDate,
      };

      mockLocalGit();

      const adapter = createMockAdapter(prInfo);
      await lookupPR(commitSha, adapter);

      // Cache should contain CachedPRInfo with numeric mergedAt
      const stored = mockStore.get(commitSha) as CachedPRInfo;
      expect(typeof stored.mergedAt).toBe('number');
      expect(stored.mergedAt).toBe(new Date(isoDate).getTime());

      // Second call reads from cache — round-trip should produce correct ISO string
      const result = await lookupPR(commitSha, adapter, { cacheOnly: true });
      expect(result).not.toBeNull();
      expect(result!.mergedAt).toBe(isoDate);
    });

    it('handles legacy ISO string mergedAt in cache (backward compatibility)', async () => {
      const commitSha = 'bbb222'.padEnd(40, '0');
      const isoDate = '2024-06-01T08:30:00.000Z';

      // Pre-populate cache with old-format CachedPRInfo (mergedAt as string via type cast)
      const legacyCached = {
        number: 10,
        title: 'Legacy PR',
        author: 'olduser',
        url: 'https://github.com/org/repo/pull/10',
        mergeCommit: 'legacy'.padEnd(40, '0'),
        baseBranch: 'main',
        mergedAt: isoDate as unknown as number,
      } satisfies CachedPRInfo;
      mockStore.set(commitSha, legacyCached);

      const result = await lookupPR(commitSha, null, { cacheOnly: true });

      expect(result).not.toBeNull();
      expect(result!.mergedAt).toBe(isoDate);
    });

    it('handles undefined mergedAt round-trip correctly', async () => {
      const commitSha = 'ccc333'.padEnd(40, '0');
      const prInfo: PRInfo = {
        number: 20,
        title: 'No date PR',
        author: 'user',
        url: 'https://github.com/org/repo/pull/20',
        mergeCommit: 'nodate'.padEnd(40, '0'),
        baseBranch: 'main',
        // mergedAt intentionally omitted
      };

      const cached: CachedPRInfo = {
        number: prInfo.number,
        title: prInfo.title,
        author: prInfo.author,
        url: prInfo.url,
        mergeCommit: prInfo.mergeCommit,
        baseBranch: prInfo.baseBranch,
        // mergedAt intentionally omitted
      };
      mockStore.set(commitSha, cached);

      const result = await lookupPR(commitSha, null, { cacheOnly: true });

      expect(result).not.toBeNull();
      expect(result!.mergedAt).toBeUndefined();
    });
  });

  describe('cache namespace', () => {
    it('builds its cache under pr-v2 on the noCache path and the registry path', async () => {
      const commitSha = 'a'.repeat(40);
      mockLocalGit();

      cacheNamespaces.length = 0;
      await lookupPR(commitSha, null, { noCache: true, skipPatchIdScan: true });
      const noCachePath = [...cacheNamespaces];
      cacheNamespaces.length = 0;
      await lookupPR(commitSha, null, { cacheOnly: true });
      const registryPath = [...cacheNamespaces];

      expect(noCachePath).toEqual(['pr-v2']);
      expect(registryPath).toEqual(['pr-v2']);
    });
  });

  describe('cached confidence', () => {
    it('fills confidence for legacy cache entries from resolvedVia', async () => {
      mockStore.set('legacy-api', {
        number: 1,
        title: '',
        author: '',
        url: 'u',
        mergeCommit: '',
        baseBranch: '',
        resolvedVia: 'api',
      });
      mockStore.set('legacy-msg', {
        number: 2,
        title: '',
        author: '',
        url: '',
        mergeCommit: '',
        baseBranch: '',
        resolvedVia: 'message',
      });

      const api = await lookupPR('legacy-api', null, { cacheOnly: true });
      const msg = await lookupPR('legacy-msg', null, { cacheOnly: true });

      expect(api!.confidence).toBe('exact');
      expect(msg!.confidence).toBe('heuristic');
    });

    it('keeps the owner-check refusal of an answer through the cache', async () => {
      const commitSha = 'a'.repeat(40);
      const outer = 'b'.repeat(40);
      const inner = 'c'.repeat(40);
      const base = 'd'.repeat(40);
      mockLocalGit({
        graph:
          graphLine(outer, [base, inner], "Merge branch 'main' of origin") +
          graphLine(inner, [base, commitSha], 'Merge pull request #7 from contrib/feature'),
      });
      const repoId = { host: 'github.com', owner: 'acme', repo: 'app' };

      const fresh = await lookupPR(commitSha, null, { repoId });
      const cached = await lookupPR(commitSha, null, { repoId, cacheOnly: true });

      expect(fresh!.refusedByOwnerCheck).toBe(true);
      expect((mockStore.get(commitSha) as CachedPRInfo).refusedByOwnerCheck).toBe(true);
      expect(cached!.refusedByOwnerCheck).toBe(true);
    });

    it('keeps a stored confidence', async () => {
      mockStore.set('stored', {
        number: 3,
        title: '',
        author: '',
        url: '',
        mergeCommit: '',
        baseBranch: '',
        resolvedVia: 'ancestry',
        confidence: 'structural',
      });

      const result = await lookupPR('stored', null, { cacheOnly: true });

      expect(result!.confidence).toBe('structural');
    });
  });
});
