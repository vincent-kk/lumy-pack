import { describe, expect, it } from 'vitest';

import { buildPullRequestUrl } from '../pr-url/index.js';

describe('buildPullRequestUrl', () => {
  it('regression A2: builds a GitHub pull request URL', () => {
    expect(
      buildPullRequestUrl(
        { host: 'github.com', owner: 'acme', repo: 'app', platform: 'github' },
        7,
      ),
    ).toBe('https://github.com/acme/app/pull/7');
  });

  it('regression A2: builds a GitLab merge request URL', () => {
    expect(
      buildPullRequestUrl(
        {
          host: 'git.corp.com',
          owner: 'grp',
          repo: 'proj',
          platform: 'gitlab-self-hosted',
        },
        9,
      ),
    ).toBe('https://git.corp.com/grp/proj/-/merge_requests/9');
  });
});
