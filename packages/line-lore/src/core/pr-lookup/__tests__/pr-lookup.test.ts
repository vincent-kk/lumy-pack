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

  it('finds PR from merge commit message (Level 1)', async () => {
    const mergeSha = 'merge'.padEnd(40, '0');
    const commitSha = 'aaa'.padEnd(40, '0');
    mockLocalGit({
      graph: graphLine(
        mergeSha,
        ['p1'.padEnd(40, '0'), commitSha],
        'Merge pull request #42 from feature/branch',
      ),
    });

    const result = await lookupPR(commitSha, null);

    expect(result).not.toBeNull();
    expect(result!.number).toBe(42);
    expect(result!.resolvedVia).toBe('ancestry');
    expect(result!.confidence).toBe('structural');
  });

  it('uses API adapter when available (Level 3)', async () => {
    const commitSha = 'bbb'.padEnd(40, '0');

    mockLocalGit();

    const prInfo: PRInfo = {
      number: 99,
      title: 'Fix bug',
      author: 'dev',
      url: 'https://github.com/org/repo/pull/99',
      mergeCommit: 'abc'.padEnd(40, '0'),
      baseBranch: 'main',
      mergedAt: new Date().toISOString(),
    };

    const adapter = createMockAdapter(prInfo);

    const result = await lookupPR(commitSha, adapter);

    expect(result).not.toBeNull();
    expect(result!.number).toBe(99);
  });

  it('returns null when no PR found at any level', async () => {
    const commitSha = 'ccc'.padEnd(40, '0');

    mockLocalGit({ facts: commitFacts('chore: nothing here') });

    const adapter = createMockAdapter(null);

    const result = await lookupPR(commitSha, adapter);
    expect(result).toBeNull();
    expect(mockFindPatchIdMatch).toHaveBeenCalledTimes(1);
  });

  it('treats a failed ancestry-graph read as an unknown chain position', async () => {
    const commitSha = 'fff'.padEnd(40, '0');
    mockLocalGit({
      facts: commitFacts('Merge pull request #5 from acme/x'),
      remoteHeadContains: true,
      graphFails: true,
    });

    const result = await lookupPR(commitSha, null);

    expect(result?.number).toBe(5);
    expect(result?.confidence).toBe('heuristic');
  });

  it('cacheOnly returns cached PRInfo when present', async () => {
    const commitSha = 'ddd'.padEnd(40, '0');
    const prInfo: PRInfo = {
      number: 55,
      title: 'Cached PR',
      author: 'dev',
      url: 'https://github.com/org/repo/pull/55',
      mergeCommit: 'def'.padEnd(40, '0'),
      baseBranch: 'main',
      mergedAt: new Date().toISOString(),
    };
    mockStore.set(commitSha, prInfo);

    const result = await lookupPR(commitSha, null, { cacheOnly: true });

    expect(result).not.toBeNull();
    expect(result!.number).toBe(55);
  });

  it('cacheOnly returns null on cache miss without calling API', async () => {
    const commitSha = 'eee'.padEnd(40, '0');
    const adapter = createMockAdapter(null);

    const result = await lookupPR(commitSha, adapter, { cacheOnly: true });

    expect(result).toBeNull();
    expect(adapter.getPRForCommit).not.toHaveBeenCalled();
    expect(mockGitExec).not.toHaveBeenCalled();
  });

  it('cacheOnly overrides noCache to allow cache reads', async () => {
    const commitSha = 'fff'.padEnd(40, '0');
    const prInfo: PRInfo = {
      number: 77,
      title: 'Override PR',
      author: 'dev',
      url: 'https://github.com/org/repo/pull/77',
      mergeCommit: 'ghi'.padEnd(40, '0'),
      baseBranch: 'main',
      mergedAt: new Date().toISOString(),
    };
    mockStore.set(commitSha, prInfo);

    const result = await lookupPR(commitSha, null, {
      cacheOnly: true,
      noCache: true,
    });

    expect(result).not.toBeNull();
    expect(result!.number).toBe(77);
  });

  describe('strategy reorder: API direct lookup first at Level 2', () => {
    it('Level 2: API direct tried first, succeeds → ancestry skipped', async () => {
      const commitSha = 'api01'.padEnd(40, '0');
      const prInfo: PRInfo = {
        number: 77,
        title: 'Direct PR',
        author: 'dev',
        url: 'https://github.com/org/repo/pull/77',
        mergeCommit: 'merge77'.padEnd(40, '0'),
        baseBranch: 'main',
        mergedAt: new Date().toISOString(),
      };

      const adapter = createMockAdapter(prInfo);

      const result = await lookupPR(commitSha, adapter);

      expect(result).not.toBeNull();
      expect(result!.number).toBe(77);
      // API was called with the blame commit SHA (direct lookup)
      expect(adapter.getPRForCommit).toHaveBeenCalledWith(commitSha);
      // local rules did not run
      expect(mockGitExec).not.toHaveBeenCalled();
    });

    it('Level 2: API direct returns no mergedAt → falls through to local rules', async () => {
      const commitSha = 'api02'.padEnd(40, '0');
      const mergeSha = 'merge02'.padEnd(40, '0');

      // API direct returns PR without mergedAt (not merged yet or unresolvable)
      const noMergedAtPR: PRInfo = {
        number: 88,
        title: 'Unmerged PR',
        author: 'dev',
        url: 'https://github.com/org/repo/pull/88',
        mergeCommit: '',
        baseBranch: 'main',
      };
      const adapter = createMockAdapter(noMergedAtPR);
      mockLocalGit({
        graph: graphLine(
          mergeSha,
          ['p1'.padEnd(40, '0'), commitSha],
          'Merge pull request #55 from feature',
        ),
      });

      const result = await lookupPR(commitSha, adapter);

      expect(result).not.toBeNull();
      expect(result!.number).toBe(55);
      // API direct was tried first (called with commitSha), then the chain merge
      expect(adapter.getPRForCommit).toHaveBeenNthCalledWith(1, commitSha);
      expect(adapter.getPRForCommit).toHaveBeenNthCalledWith(2, mergeSha);
      expect(mockGitExec).toHaveBeenCalled();
    });

    it('Level 0/1: no adapter → goes directly to local rules', async () => {
      const commitSha = 'api03'.padEnd(40, '0');
      const mergeSha = 'merge03'.padEnd(40, '0');
      mockLocalGit({
        graph: graphLine(
          mergeSha,
          ['p1'.padEnd(40, '0'), commitSha],
          'Merge pull request #33 from feature',
        ),
      });

      const result = await lookupPR(commitSha, null);

      expect(result).not.toBeNull();
      expect(result!.number).toBe(33);
      expect(mockGitExec).toHaveBeenCalled();
    });
  });

  describe('PR selection is left to the adapter', () => {
    it('asks the adapter with the commit only and returns its earliest-merged PR', async () => {
      const commitSha = 'fpbase01'.padEnd(40, '0');

      const prInfo: PRInfo = {
        number: 10,
        title: 'Feature PR (earliest merged)',
        author: 'dev',
        url: 'https://github.com/org/repo/pull/10',
        mergeCommit: 'merge10'.padEnd(40, '0'),
        baseBranch: 'release',
        mergedAt: new Date().toISOString(),
      };

      const adapter = createMockAdapter(prInfo);

      const result = await lookupPR(commitSha, adapter);

      expect(result).not.toBeNull();
      expect(result!.number).toBe(10);
      expect(adapter.getPRForCommit).toHaveBeenCalledWith(commitSha);
    });

    it('returns a PR targeting a release branch without any branch hint', async () => {
      const commitSha = 'fpbase02'.padEnd(40, '0');

      const prInfo: PRInfo = {
        number: 15,
        title: 'Release PR (backport)',
        author: 'dev',
        url: 'https://github.com/org/repo/pull/15',
        mergeCommit: 'merge15'.padEnd(40, '0'),
        baseBranch: 'release/1',
        mergedAt: new Date().toISOString(),
      };

      const adapter = createMockAdapter(prInfo);

      const result = await lookupPR(commitSha, adapter);

      expect(result).not.toBeNull();
      expect(result!.number).toBe(15);
      expect(adapter.getPRForCommit).toHaveBeenCalledWith(commitSha);
    });
  });

  describe('skipPatchIdScan and recursion depth', () => {
    it('skips patch-id when skipPatchIdScan is true', async () => {
      const commitSha = 'skip01'.padEnd(40, '0');
      mockLocalGit();

      const result = await lookupPR(commitSha, createMockAdapter(null), {
        skipPatchIdScan: true,
      });

      expect(result).toBeNull();
      expect(mockFindPatchIdMatch).not.toHaveBeenCalled();
      // facts + remote HEAD check + ancestry graph + HEAD check (empty graph, base is HEAD)
      expect(mockGitExec).toHaveBeenCalledTimes(4);
    });

    it('stops recursion at max depth 2', async () => {
      const commitSha = 'rec01'.padEnd(40, '0');
      mockLocalGit();

      const result = await lookupPR(commitSha, createMockAdapter(null), {}, 2);

      expect(result).toBeNull();
      expect(mockFindPatchIdMatch).not.toHaveBeenCalled();
    });

    it('allows patch-id at depth < max when skipPatchIdScan is false', async () => {
      const commitSha = 'rec02'.padEnd(40, '0');
      mockLocalGit();

      const result = await lookupPR(commitSha, createMockAdapter(null), {
        skipPatchIdScan: false,
      });

      expect(result).toBeNull();
      expect(mockFindPatchIdMatch).toHaveBeenCalledTimes(1);
    });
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

  describe('local rules (L3g)', () => {
    it('Level 0/1: accepts a (#N) subject committed by GitHub as exact and reads no ancestry', async () => {
      const commitSha = 'sqsh01'.padEnd(40, '0');
      mockLocalGit({
        facts: commitFacts(
          'feat: add new feature (#55)',
          'GitHub',
          'noreply@github.com',
        ),
      });

      const result = await lookupPR(commitSha, null);

      expect(result).not.toBeNull();
      expect(result!.number).toBe(55);
      expect(result!.title).toBe('feat: add new feature (#55)');
      expect(result!.url).toBe('');
      expect(result!.mergeCommit).toBe(commitSha);
      expect(result!.confidence).toBe('exact');
      expect(mockGitExec).toHaveBeenCalledTimes(1);
    });

    it('Level 0/1: a (#N) subject committed by a person is only an unconfirmed heuristic', async () => {
      const commitSha = 'sqsh03'.padEnd(40, '0');
      mockLocalGit({
        facts: commitFacts('docs: update guide (#123)'),
        remoteHeadContains: true,
      });

      const result = await lookupPR(commitSha, null);

      expect(result!.number).toBe(123);
      expect(result!.confidence).toBe('heuristic');
      // facts + remote HEAD check + ancestry graph; the remote HEAD already proves the position
      expect(mockGitExec).toHaveBeenCalledTimes(3);
    });

    it('Level 2: API direct resolves squash merge before local rules run', async () => {
      const commitSha = 'sqsh02'.padEnd(40, '0');

      const apiPR: PRInfo = {
        number: 55,
        title: 'feat: add new feature',
        author: 'dev',
        url: 'https://github.com/org/repo/pull/55',
        mergeCommit: commitSha,
        baseBranch: 'main',
        mergedAt: new Date().toISOString(),
      };
      const adapter = createMockAdapter(apiPR);

      const result = await lookupPR(commitSha, adapter);

      expect(result).not.toBeNull();
      expect(result!.number).toBe(55);
      expect(result!.confidence).toBe('exact');
      expect(mockGitExec).not.toHaveBeenCalled();
    });

    it('Level 2: adapter returns null, the commit subject answers without a second API call for the commit', async () => {
      const commitSha = 'sqsh04'.padEnd(40, '0');
      const adapter = createMockAdapter(null);
      mockLocalGit({
        facts: commitFacts(
          'feat: add new feature (#42)',
          'GitHub',
          'noreply@github.com',
        ),
      });

      const result = await lookupPR(commitSha, adapter);

      expect(result).not.toBeNull();
      expect(result!.number).toBe(42);
      expect(result!.mergeCommit).toBe(commitSha);
      expect(adapter.getPRForCommit).toHaveBeenCalledTimes(1);
      expect(adapter.getPRForCommit).toHaveBeenCalledWith(commitSha);
    });

    it('deep mode tries patch-id before returning an unconfirmed chain answer', async () => {
      const commitSha = 'a'.repeat(40);
      mockLocalGit({
        graph: graphLine(
          'b'.repeat(40),
          ['c'.repeat(40), commitSha],
          'Merge pull request #99 from feature',
        ),
      });

      const result = await lookupPR(commitSha, null, { deep: true });

      expect(result!.number).toBe(99);
      expect(result!.confidence).toBe('structural');
      expect(mockFindPatchIdMatch).toHaveBeenCalledTimes(1);
    });

    it('a merge chain answer skips patch-id when not deep', async () => {
      const commitSha = 'a'.repeat(40);
      mockLocalGit({
        graph: graphLine(
          'b'.repeat(40),
          ['c'.repeat(40), commitSha],
          'Merge pull request #64 from feature',
        ),
      });

      const result = await lookupPR(commitSha, null);

      expect(result!.number).toBe(64);
      expect(mockFindPatchIdMatch).not.toHaveBeenCalled();
      // facts + remote HEAD check + ancestry graph
      expect(mockGitExec).toHaveBeenCalledTimes(3);
    });

    it('walks from the innermost merge outward when the inner merge carries no number', async () => {
      const commitSha = 'a'.repeat(40);
      const outer = 'b'.repeat(40);
      const inner = 'c'.repeat(40);
      const base = 'd'.repeat(40);
      mockLocalGit({
        graph:
          graphLine(outer, [base, inner], 'Merge pull request #64 from feature') +
          graphLine(inner, [base, commitSha], 'Merge dev into main'),
      });

      const result = await lookupPR(commitSha, null);

      expect(result!.number).toBe(64);
      expect(result!.confidence).toBe('heuristic');
    });

    it('confirms a chain merge through the adapter and reports exact', async () => {
      const commitSha = 'a'.repeat(40);
      const mergeSha = 'b'.repeat(40);
      const confirmed: PRInfo = {
        number: 64,
        title: 'Feature',
        author: 'dev',
        url: 'https://github.com/org/repo/pull/64',
        mergeCommit: mergeSha,
        baseBranch: 'main',
        mergedAt: new Date().toISOString(),
      };
      const adapter = createMockAdapter(null);
      (adapter.getPRForCommit as ReturnType<typeof vi.fn>)
        .mockResolvedValueOnce(null)
        .mockResolvedValueOnce(confirmed);
      mockLocalGit({
        graph: graphLine(
          mergeSha,
          ['c'.repeat(40), commitSha],
          'Merge pull request #64 from feature',
        ),
      });

      const result = await lookupPR(commitSha, adapter);

      expect(result!.number).toBe(64);
      expect(result!.confidence).toBe('exact');
      expect(result!.resolvedVia).toBe('ancestry');
    });

    it('asks the adapter about at most ten chain merges per lookup', async () => {
      const commitSha = 'a'.repeat(40);
      const shaOf = (i: number) => String(i).padStart(2, '0').padEnd(40, 'e');
      const base = 'd'.repeat(40);
      // Chain of 12 numberless merges: shaOf(0) outermost … shaOf(11) innermost.
      let graph = '';
      for (let i = 0; i < 12; i++) {
        const inner = i === 11 ? commitSha : shaOf(i + 1);
        graph += graphLine(shaOf(i), [base, inner], 'Merge dev into main');
      }
      const adapter = createMockAdapter(null);
      mockLocalGit({ graph });

      const result = await lookupPR(commitSha, adapter);

      expect(result).toBeNull();
      // one direct call for the commit + ten chain calls
      expect(adapter.getPRForCommit).toHaveBeenCalledTimes(11);
    });

    it('refuses an inner merge from another owner, compares owners case-insensitively, and skips the check for _local', async () => {
      const commitSha = 'a'.repeat(40);
      const outer = 'b'.repeat(40);
      const inner = 'c'.repeat(40);
      const base = 'd'.repeat(40);
      mockLocalGit({
        graph:
          graphLine(outer, [base, inner], "Merge branch 'main' of origin") +
          graphLine(
            inner,
            [base, commitSha],
            'Merge pull request #7 from Contrib/feature',
          ),
      });

      const foreign = await lookupPR(commitSha, null, {
        repoId: { host: 'github.com', owner: 'acme', repo: 'app' },
      });
      mockStore.clear();
      const sameOwnerOtherCase = await lookupPR(commitSha, null, {
        repoId: { host: 'github.com', owner: 'CONTRIB', repo: 'app' },
      });
      mockStore.clear();
      const unknownOwner = await lookupPR(commitSha, null, {
        repoId: { host: '_local', owner: '_', repo: 'x' },
      });

      expect(foreign!.number).toBe(7);
      expect(foreign!.confidence).toBe('heuristic');
      expect(sameOwnerOtherCase!.number).toBe(7);
      expect(sameOwnerOtherCase!.confidence).toBe('structural');
      expect(unknownOwner!.confidence).toBe('structural');
    });

    it('confirms an inner merge the owner check would refuse through the adapter (fork PR into develop)', async () => {
      const commitSha = 'a'.repeat(40);
      const outer = 'b'.repeat(40);
      const inner = 'c'.repeat(40);
      const base = 'd'.repeat(40);
      const forkPR: PRInfo = {
        number: 12,
        title: 'Fork feature',
        author: 'alice',
        url: 'https://github.com/acme/app/pull/12',
        mergeCommit: inner,
        baseBranch: 'develop',
        mergedAt: new Date().toISOString(),
      };
      const adapter = createMockAdapter(null);
      (adapter.getPRForCommit as ReturnType<typeof vi.fn>).mockImplementation(
        async (sha: string) => (sha === inner ? forkPR : null),
      );
      mockLocalGit({
        graph:
          graphLine(outer, [base, inner], 'Merge pull request #50 from acme/develop') +
          graphLine(inner, [base, commitSha], 'Merge pull request #12 from alice/feature'),
      });
      const repoId = { host: 'github.com', owner: 'acme', repo: 'app' };

      const confirmed = await lookupPR(commitSha, adapter, { repoId });
      mockStore.clear();
      const unconfirmed = await lookupPR(commitSha, createMockAdapter(null), { repoId });

      expect(confirmed!.number).toBe(12);
      expect(confirmed!.confidence).toBe('exact');
      expect(confirmed!.resolvedVia).toBe('ancestry');
      expect(unconfirmed!.number).toBe(50);
      expect(unconfirmed!.confidence).toBe('heuristic');
    });

    it('marks a commit that is itself a refused foreign-owner merge unless the adapter confirms it', async () => {
      const commitSha = 'a'.repeat(40);
      const outer = 'b'.repeat(40);
      const base = 'd'.repeat(40);
      const subject = 'Merge pull request #7 from contrib/feature';
      mockLocalGit({
        facts: commitFacts(subject, 'GitHub', 'noreply@github.com'),
        graph: graphLine(outer, [base, commitSha], "Merge branch 'upstream' into main"),
      });
      const repoId = { host: 'github.com', owner: 'acme', repo: 'app' };
      const ownPR: PRInfo = {
        number: 7,
        title: 'Feature',
        author: 'dev',
        url: 'https://github.com/acme/app/pull/7',
        mergeCommit: commitSha,
        baseBranch: 'main',
        mergedAt: new Date().toISOString(),
      };

      const refused = await lookupPR(commitSha, null, { repoId });
      mockStore.clear();
      const confirmed = await lookupPR(commitSha, createMockAdapter(ownPR), { repoId });

      expect(refused!.number).toBe(7);
      expect(refused!.confidence).toBe('heuristic');
      expect(refused!.refusedByOwnerCheck).toBe(true);
      expect(confirmed!.number).toBe(7);
      expect(confirmed!.confidence).toBe('exact');
      expect(confirmed!.refusedByOwnerCheck).toBeUndefined();
    });

    it('reads the base from the configured remote', async () => {
      const commitSha = 'a'.repeat(40);
      mockLocalGit();

      await lookupPR(commitSha, null, {
        remote: 'upstream',
        skipPatchIdScan: true,
      });

      expect(mockGitExec).toHaveBeenCalledWith(
        ['merge-base', '--is-ancestor', commitSha, 'refs/remotes/upstream/HEAD'],
        expect.anything(),
      );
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
