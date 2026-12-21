import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { execFileSync } from 'node:child_process';

import { afterEach, describe, expect, it, vi } from 'vitest';

import { RepoBuilder } from '../../__tests__/helpers/repo-builder.js';
import { LineLoreErrorCode } from '../../errors/index.js';
import { graph, trace } from '../core.js';

vi.mock('@/git/executor/executor.js', async (importOriginal) => {
  const original = await importOriginal<typeof import('@/git/executor/executor.js')>();
  return {
    ...original,
    shellExec: vi.fn().mockResolvedValue({ exitCode: 1, stdout: '', stderr: '' }),
  };
});

vi.mock('@/ast/index.js', async (importOriginal) => {
  const original = await importOriginal<typeof import('@/ast/index.js')>();
  return { ...original, isAstAvailable: vi.fn().mockReturnValue(false) };
});

vi.mock('@/cache/sharded-cache.js', () => ({
  ShardedCache: class {
    async get() {
      return null;
    }
    async set() {}
    async clear() {}
  },
  cleanupLegacyCache: () => Promise.resolve(),
}));

describe('trace() against real repositories', { timeout: 60000 }, () => {
  const cleanups: Array<() => void> = [];

  afterEach(() => {
    while (cleanups.length) cleanups.pop()?.();
  });

  it('regression A2: fills prUrl from the remote when the platform CLI is unauthenticated', async () => {
    const repo = await RepoBuilder.create();
    cleanups.push(() => rmSync(repo.path, { recursive: true, force: true }));
    repo.addRemote('origin', 'https://github.com/acme/app.git');
    repo.commit({ 'base.txt': 'base\n' }, 'initial');
    repo.branch('x');
    repo.commit({ 'feature.txt': 'feature line\n' }, 'add feature');
    repo.checkout('main');
    repo.merge('x', 'Merge pull request #7 from acme/x');

    const result = await trace({
      file: 'feature.txt',
      line: 1,
      cwd: repo.path,
      noCache: true,
    });

    const prNode = result.nodes.find((n) => n.type === 'pull_request');
    expect(prNode?.prNumber).toBe(7);
    expect(prNode?.prUrl).toBe('https://github.com/acme/app/pull/7');
  });

  it('regression FIX-006: leaves prUrl unset for a number the owner check refused', async () => {
    const repo = await RepoBuilder.create();
    cleanups.push(() => rmSync(repo.path, { recursive: true, force: true }));
    repo.addRemote('origin', 'https://github.com/acme/app.git');
    repo.commit({ 'base.txt': 'base\n' }, 'initial');
    repo.run('branch', 'upstream-main', 'main');
    repo.branchFrom('contrib-feature', 'main');
    repo.commit({ 'feature.txt': 'contributor line\n' }, 'feat: contributor work');
    repo.checkout('upstream-main');
    repo.merge('contrib-feature', 'Merge pull request #7 from contrib/feature');
    repo.checkout('main');
    repo.commit({ 'local.txt': 'local\n' }, 'wip: local work');
    repo.merge('upstream-main', "Merge branch 'main' of https://github.com/acme/app");

    const result = await trace({
      file: 'feature.txt',
      line: 1,
      cwd: repo.path,
      noCache: true,
    });

    const prNode = result.nodes.find((n) => n.type === 'pull_request');
    expect(prNode?.prNumber).toBe(7);
    expect(prNode?.confidence).toBe('heuristic');
    expect(prNode?.prUrl).toBeUndefined();
  });

  it('regression FIX-001: leaves prUrl unset when the remote platform is unknown', async () => {
    const repo = await RepoBuilder.create();
    cleanups.push(() => rmSync(repo.path, { recursive: true, force: true }));
    repo.addRemote('origin', 'https://dev.azure.com/org/project/_git/repo');
    repo.commit({ 'base.txt': 'base\n' }, 'initial');
    repo.branch('x');
    repo.commit({ 'feature.txt': 'feature line\n' }, 'add feature');
    repo.checkout('main');
    repo.merge('x', 'Merged PR 99: add feature');

    const result = await trace({
      file: 'feature.txt',
      line: 1,
      cwd: repo.path,
      noCache: true,
    });

    const prNode = result.nodes.find((n) => n.type === 'pull_request');
    expect(prNode?.prNumber).toBe(99);
    expect(prNode?.prUrl).toBeUndefined();
  });

  it('regression A4: resolves an absolute file path through a symlinked temp directory', async () => {
    const parent = mkdtempSync(join(tmpdir(), 'line-lore-a4-'));
    cleanups.push(() => rmSync(parent, { recursive: true, force: true }));
    const repoDir = join(parent, 'repo');
    mkdirSync(repoDir);
    const git = (...args: string[]) =>
      execFileSync('git', args, { cwd: repoDir, stdio: 'pipe' });
    git('init', '-b', 'main');
    git('config', 'user.name', 'Test User');
    git('config', 'user.email', 'test@test.com');
    git('config', 'commit.gpgsign', 'false');
    writeFileSync(join(repoDir, 'a.txt'), 'hello\n');
    git('add', '-A');
    git('commit', '-m', 'initial');

    const result = await trace({
      file: join(parent, 'repo', 'a.txt'),
      line: 1,
      cwd: parent,
      noCache: true,
    });

    expect(result.nodes.some((n) => n.type === 'original_commit')).toBe(true);
  });

  it('regression D7: graph() detects the platform in options.cwd, not the process directory', async () => {
    const repo = await RepoBuilder.create();
    cleanups.push(() => rmSync(repo.path, { recursive: true, force: true }));
    repo.addRemote('origin', 'https://github.com/acme/app.git');
    const originalCwd = process.cwd();
    process.chdir('/');
    try {
      await expect(
        graph({ type: 'pr', number: 1, cwd: repo.path }),
      ).rejects.toMatchObject({
        code: LineLoreErrorCode.CLI_NOT_AUTHENTICATED,
      });
    } finally {
      process.chdir(originalCwd);
    }
  });
});
