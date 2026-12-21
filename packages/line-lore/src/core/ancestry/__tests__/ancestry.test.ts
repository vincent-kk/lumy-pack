import { beforeEach, describe, expect, it, vi } from 'vitest';

import { LineLoreError, LineLoreErrorCode } from '@/errors/errors.js';
import { gitExec } from '@/git/executor/executor.js';

import { chooseBaseRef } from '../git-reads/choose-base-ref.js';
import { extractPRFromMergeMessage } from '../git-reads/extract-pr-from-merge-message.js';
import { isAncestorOrEqual } from '../git-reads/is-ancestor-or-equal.js';
import {
  DEFAULT_ANCESTRY_TIMEOUT,
  readAncestryGraph,
} from '../git-reads/read-ancestry-graph.js';
import { readCommitFacts } from '../git-reads/read-commit-facts.js';

vi.mock('@/git/executor/executor.js', () => ({
  gitExec: vi.fn(),
}));

const mockGitExec = gitExec as ReturnType<typeof vi.fn>;
const SHA = 'abc123'.padEnd(40, '0');
const ok = (stdout: string, exitCode = 0) => ({ stdout, stderr: '', exitCode });

describe('readCommitFacts', () => {
  beforeEach(() => {
    mockGitExec.mockReset();
  });

  it('reads parents, subject and committer with one git process', async () => {
    mockGitExec.mockResolvedValueOnce(
      ok('p1 p2\x1fMerge pull request #4 from a/b\x1fGitHub\x1fnoreply@github.com'),
    );

    const facts = await readCommitFacts(SHA, { cwd: '/repo' });

    expect(facts).toEqual({
      parents: ['p1', 'p2'],
      subject: 'Merge pull request #4 from a/b',
      committerName: 'GitHub',
      committerEmail: 'noreply@github.com',
    });
    expect(mockGitExec).toHaveBeenCalledTimes(1);
    expect(mockGitExec.mock.calls[0][0]).toEqual([
      'log',
      '-1',
      '--no-show-signature',
      '--format=%P%x1f%s%x1f%cn%x1f%ce',
      SHA,
    ]);
  });

  it('returns no parents for a root commit', async () => {
    mockGitExec.mockResolvedValueOnce(ok('\x1froot\x1fDev\x1fd@e.com'));

    expect((await readCommitFacts(SHA))!.parents).toEqual([]);
  });

  it('returns null on git failure or empty output', async () => {
    mockGitExec.mockRejectedValueOnce(
      new LineLoreError(LineLoreErrorCode.GIT_COMMAND_FAILED, 'boom'),
    );
    mockGitExec.mockResolvedValueOnce(ok(''));

    expect(await readCommitFacts(SHA)).toBeNull();
    expect(await readCommitFacts(SHA)).toBeNull();
  });
});

describe('isAncestorOrEqual', () => {
  beforeEach(() => {
    mockGitExec.mockReset();
  });

  it('is true on exit code 0 and false on 1 or 128, allowing both codes', async () => {
    mockGitExec
      .mockResolvedValueOnce(ok('', 0))
      .mockResolvedValueOnce(ok('', 1))
      .mockResolvedValueOnce(ok('', 128));

    expect(await isAncestorOrEqual(SHA, 'HEAD')).toBe(true);
    expect(await isAncestorOrEqual(SHA, 'HEAD')).toBe(false);
    expect(await isAncestorOrEqual(SHA, 'refs/remotes/origin/HEAD')).toBe(false);
    expect(mockGitExec.mock.calls[0][1]).toMatchObject({
      allowExitCodes: [1, 128],
    });
  });

  it('is false when git throws', async () => {
    mockGitExec.mockRejectedValueOnce(new Error('timeout'));

    expect(await isAncestorOrEqual(SHA, 'HEAD')).toBe(false);
  });
});

describe('chooseBaseRef', () => {
  beforeEach(() => {
    mockGitExec.mockReset();
  });

  it('prefers the remote HEAD when the commit is its ancestor', async () => {
    mockGitExec.mockResolvedValueOnce(ok('', 0));

    expect(await chooseBaseRef(SHA, 'upstream')).toEqual({
      ref: 'refs/remotes/upstream/HEAD',
      containsCommit: true,
    });
    expect(mockGitExec.mock.calls[0][0]).toEqual([
      'merge-base',
      '--is-ancestor',
      SHA,
      'refs/remotes/upstream/HEAD',
    ]);
  });

  it('falls back to HEAD when the commit is not an ancestor or the remote HEAD is missing', async () => {
    mockGitExec.mockResolvedValueOnce(ok('', 1)).mockResolvedValueOnce(ok('', 128));

    const notAncestor = await chooseBaseRef(SHA, 'origin');
    const missing = await chooseBaseRef(SHA, 'origin');

    expect(notAncestor).toEqual({ ref: 'HEAD', containsCommit: false });
    expect(missing).toEqual({ ref: 'HEAD', containsCommit: false });
  });
});

describe('readAncestryGraph', () => {
  beforeEach(() => {
    mockGitExec.mockReset();
  });

  it('reads one ancestry-path log into a graph with the default timeout', async () => {
    mockGitExec.mockResolvedValueOnce(
      ok('m2\x1fm1 side\x1fMerge pull request #2 from a/b\nm1\x1f\x1froot-ish\n'),
    );

    const graph = await readAncestryGraph(SHA, 'HEAD', { cwd: '/repo' });

    expect(graph?.get('m2')).toEqual({
      parents: ['m1', 'side'],
      subject: 'Merge pull request #2 from a/b',
    });
    expect(graph?.get('m1')).toEqual({ parents: [], subject: 'root-ish' });
    expect(mockGitExec).toHaveBeenCalledTimes(1);
    expect(mockGitExec).toHaveBeenCalledWith(
      [
        'log',
        '--ancestry-path',
        '--no-show-signature',
        '--format=%H%x1f%P%x1f%s',
        `${SHA}..HEAD`],
      expect.objectContaining({ cwd: '/repo', timeout: DEFAULT_ANCESTRY_TIMEOUT }),
    );
  });

  it('uses a caller-provided timeout', async () => {
    mockGitExec.mockResolvedValueOnce(ok(''));

    await readAncestryGraph(SHA, 'HEAD', { timeout: 1234 });

    expect(mockGitExec.mock.calls[0][1]).toMatchObject({ timeout: 1234 });
  });

  it('returns null on git failure, so a failed read is not mistaken for an empty history', async () => {
    mockGitExec.mockRejectedValueOnce(
      new LineLoreError(LineLoreErrorCode.GIT_TIMEOUT, 'slow'),
    );

    expect(await readAncestryGraph(SHA, 'HEAD')).toBeNull();
  });
});

describe('extractPRFromMergeMessage', () => {
  it('extracts PR from GitHub merge commit message', () => {
    expect(
      extractPRFromMergeMessage('Merge pull request #102 from owner/branch'),
    ).toBe(102);
  });

  it('extracts PR from squash merge convention', () => {
    expect(extractPRFromMergeMessage('feat: add validation (#55)')).toBe(55);
  });

  it('extracts MR from GitLab merge commit message', () => {
    expect(
      extractPRFromMergeMessage('See merge request group/project!123'),
    ).toBe(123);
  });

  it('extracts PR number from Azure DevOps merge message', () => {
    expect(extractPRFromMergeMessage('Merged PR 99: Add feature')).toBe(99);
  });

  it('extracts PR number from Azure DevOps merge message with longer title', () => {
    expect(
      extractPRFromMergeMessage(
        'Merged PR 123: Fix bug in authentication module',
      ),
    ).toBe(123);
  });

  it('returns null when no PR number found', () => {
    expect(extractPRFromMergeMessage('fix: something')).toBeNull();
  });

  it('extracts MR from GitLab with nested namespace', () => {
    expect(
      extractPRFromMergeMessage('See merge request group/subgroup/project!789'),
    ).toBe(789);
  });

  it('extracts MR from GitLab without project path', () => {
    expect(extractPRFromMergeMessage('See merge request !123')).toBe(123);
  });

  it('returns null for bare !N on any platform (false positive prevention)', () => {
    expect(extractPRFromMergeMessage('breaking change!5')).toBeNull();
    expect(extractPRFromMergeMessage('fix: handle edge case!3')).toBeNull();
    expect(extractPRFromMergeMessage('version bump to v2!1')).toBeNull();
  });

  it('returns null for bare !N even with explicit gitlab platform', () => {
    expect(extractPRFromMergeMessage('breaking change!5', 'gitlab')).toBeNull();
  });
});
