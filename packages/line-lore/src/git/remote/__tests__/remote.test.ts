import { describe, expect, it } from 'vitest';

import { LineLoreError, LineLoreErrorCode } from '@/errors/errors.js';

import { detectPlatform, parseRemoteUrl } from '../index.js';

describe('parseRemoteUrl', () => {
  it('parses HTTPS GitHub URL', () => {
    const result = parseRemoteUrl('https://github.com/owner/repo.git');
    expect(result).toEqual({
      host: 'github.com',
      owner: 'owner',
      repo: 'repo',
      platform: 'github',
    });
  });

  it('parses SSH GitHub URL', () => {
    const result = parseRemoteUrl('git@github.com:owner/repo.git');
    expect(result).toEqual({
      host: 'github.com',
      owner: 'owner',
      repo: 'repo',
      platform: 'github',
    });
  });

  it('parses GitLab URL', () => {
    const result = parseRemoteUrl('https://gitlab.com/owner/repo.git');
    expect(result).toEqual({
      host: 'gitlab.com',
      owner: 'owner',
      repo: 'repo',
      platform: 'gitlab',
    });
  });

  it('detects enterprise host as unknown', () => {
    const result = parseRemoteUrl('https://git.corp.com/team/project.git');
    expect(result).toEqual({
      host: 'git.corp.com',
      owner: 'team',
      repo: 'project',
      platform: 'unknown',
    });
  });

  it('throws INVALID_REMOTE_URL for invalid URLs', () => {
    try {
      parseRemoteUrl('not-a-url');
      expect.unreachable('should have thrown');
    } catch (err) {
      expect(err).toBeInstanceOf(LineLoreError);
      expect((err as LineLoreError).code).toBe(
        LineLoreErrorCode.INVALID_REMOTE_URL,
      );
    }
  });

  it('parses SSH with ssh:// prefix', () => {
    const result = parseRemoteUrl('ssh://git@github.com/owner/repo.git');
    expect(result).toEqual({
      host: 'github.com',
      owner: 'owner',
      repo: 'repo',
      platform: 'github',
    });
  });

  it('strips .git suffix from repo name', () => {
    const withGit = parseRemoteUrl('https://github.com/owner/repo.git');
    const withoutGit = parseRemoteUrl('https://github.com/owner/repo');
    expect(withGit.repo).toBe('repo');
    expect(withoutGit.repo).toBe('repo');
  });
});

describe('detectPlatform', () => {
  it('returns github for github.com', () => {
    expect(detectPlatform('github.com')).toBe('github');
  });

  it('returns gitlab for gitlab.com', () => {
    expect(detectPlatform('gitlab.com')).toBe('gitlab');
  });

  it('returns unknown for other hosts', () => {
    expect(detectPlatform('bitbucket.org')).toBe('unknown');
  });
});

describe('parseRemoteUrl regressions', () => {
  it('regression D2: drops userinfo from https URLs and never echoes it', () => {
    const result = parseRemoteUrl('https://user:token@github.com/o/r');
    expect(result).toMatchObject({ host: 'github.com', owner: 'o', repo: 'r' });
    const json = JSON.stringify(result);
    expect(json).not.toContain('user');
    expect(json).not.toContain('token');
  });

  it('regression D2: parses ssh URL with port', () => {
    const result = parseRemoteUrl('ssh://git@github.com:2222/o/r.git');
    expect(result).toMatchObject({ host: 'github.com', owner: 'o', repo: 'r' });
  });

  it('regression D2: accepts any scp user name', () => {
    const result = parseRemoteUrl('deploy@github.com:o/r.git');
    expect(result).toMatchObject({ host: 'github.com', owner: 'o', repo: 'r' });
  });

  it('regression D2: scp form has no port (guard)', () => {
    const result = parseRemoteUrl('git@github.com:2222/r.git');
    expect(result).toMatchObject({
      host: 'github.com',
      owner: '2222',
      repo: 'r',
    });
  });

  it('regression D2: trims trailing slashes and .git/', () => {
    expect(parseRemoteUrl('https://github.com/o/r/').repo).toBe('r');
    expect(parseRemoteUrl('https://github.com/o/r.git/').repo).toBe('r');
  });

  it('regression D2: lowercases host', () => {
    const result = parseRemoteUrl('https://GitHub.com/o/r');
    expect(result.host).toBe('github.com');
    expect(result.platform).toBe('github');
  });

  it.each(['https://github.com/o/r?x=1', 'https://github.com/o/r#x'])(
    'regression D2: rejects %s',
    (url) => {
      expect(() => parseRemoteUrl(url)).toThrow(LineLoreError);
      try {
        parseRemoteUrl(url);
      } catch (err) {
        expect((err as LineLoreError).code).toBe(
          LineLoreErrorCode.INVALID_REMOTE_URL,
        );
      }
    },
  );

  it('regression D2: rejected credentialed URL leaks no credential', () => {
    let caught: unknown;
    try {
      parseRemoteUrl('https://user:s3cret@github.com/o/r?x=1');
    } catch (err) {
      caught = err;
    }
    expect(caught).toBeInstanceOf(LineLoreError);
    const error = caught as LineLoreError;
    expect(error.code).toBe(LineLoreErrorCode.INVALID_REMOTE_URL);
    const dump = `${error.message}${JSON.stringify(error.context)}`;
    expect(dump).not.toContain('s3cret');
    expect(dump).not.toContain('user:');
  });

  it('regression D2: a password containing @ is fully redacted', () => {
    let caught: unknown;
    try {
      parseRemoteUrl('https://user:p@ss@github.com/o/r?x=1');
    } catch (err) {
      caught = err;
    }
    expect(caught).toBeInstanceOf(LineLoreError);
    const error = caught as LineLoreError;
    const dump = `${error.message}${JSON.stringify(error.context)}`;
    expect(dump).not.toContain('ss@');
    expect(dump).toContain('***@github.com/o/r');
  });

  it('regression D2: rejects an unencoded / in the password without leaking it', () => {
    for (const url of [
      'https://user:pa/ss@host.example/o/r',
      'user:pa/ss@host.example:o/r',
    ]) {
      let caught: unknown;
      try {
        parseRemoteUrl(url);
      } catch (err) {
        caught = err;
      }
      expect(caught).toBeInstanceOf(LineLoreError);
      const error = caught as LineLoreError;
      const dump = `${error.message}${JSON.stringify(error.context)}`;
      expect(dump).not.toContain('pa/ss');
      expect(dump).not.toContain('user:pa');
    }
  });

  it.each([
    'https://user:pa#ss@github.com/o/r',
    'https://user:pa?ss@github.com/o/r',
  ])(
    'regression D2: a # or ? in the password of %s is fully redacted',
    (url) => {
      let caught: unknown;
      try {
        parseRemoteUrl(url);
      } catch (err) {
        caught = err;
      }
      expect(caught).toBeInstanceOf(LineLoreError);
      const error = caught as LineLoreError;
      const dump = `${error.message}${JSON.stringify(error.context)}`;
      expect(dump).not.toContain('user:pa');
      expect(dump).toContain('***@github.com/o/r');
    },
  );

  it('regression A3: repeated slashes in the path are collapsed', () => {
    const result = parseRemoteUrl('https://github.com//o//r');
    expect(result.owner).toBe('o');
    expect(result.repo).toBe('r');
  });

  it('regression D2: rejects file:// and local paths', () => {
    expect(() => parseRemoteUrl('file:///srv/o/r.git')).toThrow(LineLoreError);
    expect(() => parseRemoteUrl('/srv/o/r.git')).toThrow(LineLoreError);
    expect(() => parseRemoteUrl('../o/r.git')).toThrow(LineLoreError);
  });

  it('regression A3: self-hosted gitlab host is gitlab-self-hosted', () => {
    expect(parseRemoteUrl('git@gitlab.example.com:o/r.git').platform).toBe(
      'gitlab-self-hosted',
    );
    expect(detectPlatform('GitLab.Example.com')).toBe('gitlab-self-hosted');
    expect(detectPlatform('git.corp.example')).toBe('unknown');
  });
});
