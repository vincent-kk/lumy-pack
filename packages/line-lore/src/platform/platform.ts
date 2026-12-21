import { gitExec } from '../git/executor.js';
import { getRemoteInfo } from '../git/remote.js';
import type {
  PlatformAdapter,
  PlatformType,
  RemoteInfo,
} from '../types/index.js';

import { GitHubAdapter } from './github/index.js';
import { GitHubEnterpriseAdapter } from './github/index.js';
import { GitLabAdapter } from './gitlab/index.js';
import { GitLabSelfHostedAdapter } from './gitlab/index.js';

/**
 * Resolves the platform adapter for a remote without calling `gh` or `glab`
 * before detection completes. For hosts other than github.com and gitlab.com,
 * `git config line-lore.<host>.platform` (host in lowercase) may override the
 * name-based platform with github, github-enterprise, gitlab or
 * gitlab-self-hosted; other values are ignored.
 *
 * @param options - `cwd` of the repository and the `remoteName` (default origin).
 * @returns The adapter and the remote info with the resolved platform.
 * @throws LineLoreError when the remote cannot be read or parsed.
 */
export async function detectPlatformAdapter(options?: {
  cwd?: string;
  remoteName?: string;
}): Promise<{ adapter: PlatformAdapter; remote: RemoteInfo }> {
  const remote = await getRemoteInfo(options?.remoteName, {
    cwd: options?.cwd,
  });

  const platform = await readPlatformOverride(remote.host, options?.cwd);
  const resolved = platform ? { ...remote, platform } : remote;
  const adapter = createAdapter(resolved, options?.remoteName, options?.cwd);
  return { adapter, remote: resolved };
}

const OVERRIDABLE_PLATFORMS: readonly PlatformType[] = [
  'github',
  'github-enterprise',
  'gitlab',
  'gitlab-self-hosted',
];

async function readPlatformOverride(
  host: string,
  cwd?: string,
): Promise<PlatformType | undefined> {
  if (host === 'github.com' || host === 'gitlab.com') return undefined;
  const value = await gitExec(
    ['config', '--get', `line-lore.${host}.platform`],
    { cwd, allowExitCodes: [1] },
  ).then((result) => result.stdout.trim(), () => '');
  return OVERRIDABLE_PLATFORMS.find((platform) => platform === value);
}

/**
 * Builds the adapter matching `remote.platform`; `unknown` yields a
 * GitHubEnterpriseAdapter.
 *
 * @param remote - Parsed remote info.
 * @param remoteName - Git remote name passed to the adapter.
 * @param cwd - Repository directory passed to the adapter.
 * @returns The platform adapter.
 */
export function createAdapter(
  remote: RemoteInfo,
  remoteName?: string,
  cwd?: string,
): PlatformAdapter {
  switch (remote.platform) {
    case 'github':
      return new GitHubAdapter({ hostname: remote.host, remoteName, cwd });
    case 'github-enterprise':
      return new GitHubEnterpriseAdapter(remote.host, { remoteName, cwd });
    case 'gitlab':
      return new GitLabAdapter({ hostname: remote.host, remoteName, cwd });
    case 'gitlab-self-hosted':
      return new GitLabSelfHostedAdapter(remote.host, { remoteName, cwd });
    case 'unknown':
      // Try GitHub first for unknown hosts (enterprise)
      return new GitHubEnterpriseAdapter(remote.host, { remoteName, cwd });
  }
}
