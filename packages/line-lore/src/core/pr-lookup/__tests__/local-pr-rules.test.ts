import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { lookupPR } from '@/core/pr-lookup/index.js';
import type { Committer } from '../../../__tests__/helpers/repo-builder.js';
import { RepoBuilder } from '../../../__tests__/helpers/repo-builder.js';

const GITHUB: Committer = { name: 'GitHub', email: 'noreply@github.com' };
const REPO_ID = { host: 'github.com', owner: 'acme', repo: 'app' };

describe('L3g local PR rules (no API)', { timeout: 30000 }, () => {
  let repo: RepoBuilder;
  let fileIndex: number;

  beforeEach(async () => {
    repo = await RepoBuilder.create();
    fileIndex = 0;
    repo.commit({ 'base.txt': 'base\n' }, 'chore: initial import');
  });

  afterEach(async () => {
    await repo.cleanup();
  });

  /** Commit a file nobody else touches, so branches never conflict. */
  function edit(message: string, committer?: Committer): string {
    fileIndex++;
    return repo.commit({ [`f${fileIndex}.txt`]: `${message}\n` }, message, {
      committer,
    });
  }

  /** GitHub "Create a merge commit": `Merge pull request #N from acme/<branch>`. */
  function mergePR(base: string, branch: string, n: number): string {
    repo.checkout(base);
    return repo.merge(
      branch,
      `Merge pull request #${n} from acme/${branch}\n\n${branch}`,
      { committer: GITHUB },
    );
  }

  /** A merge GitHub writes for a pull request from another owner's branch. */
  function mergeForeign(base: string, branch: string, subject: string): string {
    repo.checkout(base);
    return repo.merge(branch, subject, { committer: GITHUB });
  }

  function lookup(sha: string, options: { deep?: boolean } = {}) {
    return lookupPR(sha, null, {
      cwd: repo.path,
      repoId: REPO_ID,
      remote: 'origin',
      noCache: true,
      ...options,
    });
  }

  it('L3g case i: a human-committed (#N) on main is an unconfirmed number', async () => {
    const c = edit('docs: update guide (#123)');

    const result = await lookup(c);

    expect(result?.number).toBe(123);
    expect(result?.confidence).toBe('heuristic');
    expect(result?.resolvedVia).toBe('message');
  });

  it('L3g case i-github: the same (#N) committed by GitHub is exact', async () => {
    const c = edit('docs: update guide (#123)', GITHUB);

    const result = await lookup(c);

    expect(result?.number).toBe(123);
    expect(result?.confidence).toBe('exact');
    expect(result?.resolvedVia).toBe('message');
  });

  it('L3g case i-off-chain: a human-committed (#123) on a feature branch yields the merging PR', async () => {
    repo.branch('feat');
    const c = edit('fix: x (#123)');
    mergePR('main', 'feat', 130);

    const result = await lookup(c);

    expect(result?.number).toBe(130);
    expect(result?.confidence).toBe('structural');
    expect(result?.resolvedVia).toBe('ancestry');
  });

  it('L3g case b1: a feature line merged into develop, released by a later PR, belongs to the feature PR', async () => {
    repo.run('branch', 'develop', 'main');
    repo.branchFrom('feat-a', 'develop');
    const c = edit('feat: a');
    repo.branchFrom('feat-b', 'develop');
    edit('feat: b');
    mergePR('develop', 'feat-a', 31);
    mergePR('develop', 'feat-b', 32);
    repo.checkout('develop');
    edit('chore: bump version');
    mergePR('main', 'develop', 40);

    const result = await lookup(c);

    expect(result?.number).toBe(31);
    expect(result?.confidence).toBe('structural');
  });

  it('L3g case e: a release-branch PR back-merged into main keeps the release PR number', async () => {
    repo.run('branch', 'release/2', 'main');
    repo.branchFrom('fix-r', 'release/2');
    const c = edit('fix: release fix');
    mergePR('release/2', 'fix-r', 71);
    repo.branchFrom('p72', 'main');
    edit('feat: main 72 (#72)', GITHUB);
    mergePR('main', 'p72', 72);
    repo.checkout('main');
    edit('chore: direct push on main');
    repo.checkout('release/2');
    repo.merge('main', "Merge branch 'main' into release/2");
    mergePR('main', 'release/2', 74);
    repo.setRemoteHead('origin', 'main');

    const result = await lookup(c);

    expect(result?.number).toBe(71);
    expect(result?.confidence).toBe('structural');
  });

  it('L3g case x1: a fork-internal inner PR number is refused and the outer PR wins', async () => {
    repo.branch('contrib-trunk');
    repo.branchFrom('contrib-feature', 'contrib-trunk');
    const c = edit('feat: fork work');
    mergeForeign(
      'contrib-trunk',
      'contrib-feature',
      'Merge pull request #4 from contrib/feature',
    );
    mergeForeign(
      'main',
      'contrib-trunk',
      'Merge pull request #95 from contrib/trunk',
    );

    const result = await lookup(c);

    expect(result?.number).toBe(95);
    expect(result?.confidence).toBe('heuristic');
  });

  it('L3g case x3: a refused number is the unconfirmed fallback when no outer merge carries a number', async () => {
    repo.run('branch', 'upstream-main', 'main');
    repo.branchFrom('contrib-feature', 'main');
    const c = edit('feat: contributor work');
    mergeForeign(
      'upstream-main',
      'contrib-feature',
      'Merge pull request #7 from contrib/feature',
    );
    repo.checkout('main');
    edit('wip: local work');
    repo.merge(
      'upstream-main',
      "Merge branch 'main' of https://github.com/acme/app",
    );

    const result = await lookup(c);

    expect(result?.number).toBe(7);
    expect(result?.confidence).toBe('heuristic');
  });

  it('L3g case a3-base: a commit reachable from the remote HEAD is judged on that chain, not on the checked-out branch', async () => {
    repo.run('branch', 'release/1', 'main');
    repo.branchFrom('fx', 'main');
    const c = edit('fix: shared fix');
    mergePR('release/1', 'fx', 31);
    repo.checkout('main');
    edit('chore: main moves');
    mergePR('main', 'fx', 32);
    repo.setRemoteHead('origin', 'main');
    repo.checkout('release/1');

    const result = await lookup(c);

    expect(result?.number).toBe(32);
    expect(result?.confidence).toBe('structural');
  });

  it('L3g case c6 known limitation: a lower stacked PR commit carried by the upper PR gets the upper PR number', async () => {
    repo.branch('A');
    const c = edit('feat: a1');
    repo.branchFrom('B', 'A');
    edit('feat: b1');
    mergePR('main', 'B', 52);

    const result = await lookup(c);

    // GitHub itself answers 51 (the lower PR); the local graph only shows 52.
    expect(result?.number).toBe(52);
    expect(result?.confidence).toBe('structural');
  });
});
