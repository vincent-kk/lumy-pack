import { execFileSync } from 'node:child_process';

import { afterEach, describe, expect, it, vi } from 'vitest';

import { RepoBuilder } from '../../__tests__/helpers/repo-builder.js';
import * as executor from '../../git/executor/index.js';
import { GitHubAdapter } from '../github/github-adapter/index.js';
import { GitHubEnterpriseAdapter } from '../github/github-enterprise-adapter/index.js';
import { GitLabAdapter } from '../gitlab/gitlab-adapter/index.js';
import { GitLabSelfHostedAdapter } from '../gitlab/gitlab-self-hosted-adapter/index.js';
import { createAdapter, detectPlatformAdapter } from '../platform.js';
import { RequestScheduler } from '../scheduler/request-scheduler.js';

vi.mock('../../git/executor/index.js', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../git/executor/index.js')>();
  return {
    ...actual,
    gitExec: vi.fn(actual.gitExec),
    shellExec: vi.fn(actual.shellExec),
  };
});

describe('detectPlatformAdapter regressions', () => {
  const repos: RepoBuilder[] = [];
  afterEach(async () => {
    vi.mocked(executor.shellExec).mockClear();
    await Promise.all(repos.splice(0).map((r) => r.cleanup()));
  });

  async function repoWithRemote(url: string): Promise<RepoBuilder> {
    const repo = await RepoBuilder.create();
    repos.push(repo);
    repo.addRemote('origin', url);
    return repo;
  }

  it('regression D3: gitlab self-hosted host never calls gh', async () => {
    const repo = await repoWithRemote('git@gitlab.example.com:o/r.git');
    const { adapter, remote } = await detectPlatformAdapter({ cwd: repo.path });
    expect(remote.platform).toBe('gitlab-self-hosted');
    expect(adapter).toBeInstanceOf(GitLabSelfHostedAdapter);
    expect(executor.shellExec).not.toHaveBeenCalled();
  });

  it('regression D3: git config line-lore.<host>.platform overrides unknown', async () => {
    const repo = await repoWithRemote('git@git.corp.example:o/r');
    execFileSync(
      'git',
      ['config', 'line-lore.git.corp.example.platform', 'gitlab-self-hosted'],
      { cwd: repo.path },
    );
    const { adapter, remote } = await detectPlatformAdapter({ cwd: repo.path });
    expect(remote.platform).toBe('gitlab-self-hosted');
    expect(adapter).toBeInstanceOf(GitLabSelfHostedAdapter);
  });

  it('regression D3: without config unknown host stays GitHubEnterpriseAdapter (guard)', async () => {
    const repo = await repoWithRemote('git@git.corp.example:o/r');
    const { adapter } = await detectPlatformAdapter({ cwd: repo.path });
    expect(adapter).toBeInstanceOf(GitHubEnterpriseAdapter);
  });

  it('regression D3: invalid config value is ignored (guard)', async () => {
    const repo = await repoWithRemote('git@git.corp.example:o/r');
    execFileSync(
      'git',
      ['config', 'line-lore.git.corp.example.platform', 'bogus'],
      { cwd: repo.path },
    );
    const { adapter } = await detectPlatformAdapter({ cwd: repo.path });
    expect(adapter).toBeInstanceOf(GitHubEnterpriseAdapter);
  });

  it('regression D3: a failing git config read keeps the name-based platform', async () => {
    const repo = await repoWithRemote('git@git.corp.example:o/r');
    const actual = await vi.importActual<
      typeof import('../../git/executor/index.js')
    >('../../git/executor/index.js');
    vi.mocked(executor.gitExec)
      .mockImplementationOnce(actual.gitExec)
      .mockRejectedValueOnce(new Error('config read failed'));
    const { adapter, remote } = await detectPlatformAdapter({ cwd: repo.path });
    expect(remote.platform).toBe('unknown');
    expect(adapter).toBeInstanceOf(GitHubEnterpriseAdapter);
  });
});

describe('createAdapter', () => {
  it('creates GitHubAdapter for github platform', () => {
    const adapter = createAdapter({
      platform: 'github',
      host: 'github.com',
      owner: 'org',
      repo: 'repo',
    });
    expect(adapter).toBeInstanceOf(GitHubAdapter);
    expect(adapter.platform).toBe('github');
  });

  it('creates GitHubEnterpriseAdapter for github-enterprise', () => {
    const adapter = createAdapter({
      platform: 'github-enterprise',
      host: 'git.corp.com',
      owner: 'org',
      repo: 'repo',
    });
    expect(adapter).toBeInstanceOf(GitHubEnterpriseAdapter);
    expect(adapter.platform).toBe('github-enterprise');
  });

  it('creates GitLabAdapter for gitlab platform', () => {
    const adapter = createAdapter({
      platform: 'gitlab',
      host: 'gitlab.com',
      owner: 'org',
      repo: 'repo',
    });
    expect(adapter).toBeInstanceOf(GitLabAdapter);
    expect(adapter.platform).toBe('gitlab');
  });

  it('creates GitLabSelfHostedAdapter for gitlab-self-hosted', () => {
    const adapter = createAdapter({
      platform: 'gitlab-self-hosted',
      host: 'gitlab.corp.com',
      owner: 'org',
      repo: 'repo',
    });
    expect(adapter).toBeInstanceOf(GitLabSelfHostedAdapter);
    expect(adapter.platform).toBe('gitlab-self-hosted');
  });

  it('defaults to GitHubEnterpriseAdapter for unknown platform', () => {
    const adapter = createAdapter({
      platform: 'unknown',
      host: 'custom.git.com',
      owner: 'org',
      repo: 'repo',
    });
    expect(adapter).toBeInstanceOf(GitHubEnterpriseAdapter);
  });
});

describe('RequestScheduler', () => {
  it('reports not rate limited initially', () => {
    const scheduler = new RequestScheduler();
    expect(scheduler.isRateLimited()).toBe(false);
  });

  it('reports rate limited when remaining < threshold', () => {
    const scheduler = new RequestScheduler({ rateLimitThreshold: 10 });
    scheduler.updateRateLimit({
      limit: 5000,
      remaining: 5,
      resetAt: new Date().toISOString(),
    });
    expect(scheduler.isRateLimited()).toBe(true);
  });

  it('returns null rate limit when not set', () => {
    const scheduler = new RequestScheduler();
    expect(scheduler.getRateLimit()).toBeNull();
  });
});
