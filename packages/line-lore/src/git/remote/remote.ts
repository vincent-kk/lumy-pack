import { LineLoreError, LineLoreErrorCode } from '../../errors/index.js';
import type { RemoteInfo } from '../../types/index.js';

import { gitExec } from '../executor/index.js';
import { redactRemoteUrl } from './utils/redact-remote-url.js';
import { splitRemotePath } from './utils/split-remote-path.js';
import { splitRemoteUrl } from './utils/split-remote-url.js';

/**
 * Parses a git remote URL into host, owner, repo and platform.
 *
 * @param url - Remote URL in URL form (`ssh`, `git`, `http`, `https`,
 *   `git+ssh`, `ssh+git`) or scp form (`[user@]host:path`).
 * @returns Remote info with user info and port dropped and the host lowercased.
 * @throws LineLoreError `INVALID_REMOTE_URL` for query/fragment URLs, local
 *   paths, `file://`, or fewer than two path segments. The message and context
 *   contain only a redacted URL.
 */
export function parseRemoteUrl(url: string): RemoteInfo {
  const parts = splitRemoteUrl(url);
  const target = parts && splitRemotePath(parts.path);
  if (!parts || !target) {
    const safeUrl = redactRemoteUrl(url);
    throw new LineLoreError(
      LineLoreErrorCode.INVALID_REMOTE_URL,
      `Cannot parse remote URL: ${safeUrl}`,
      { url: safeUrl },
    );
  }
  return {
    host: parts.host,
    ...target,
    platform: detectPlatform(parts.host),
  };
}

/**
 * Classifies a host by name.
 *
 * @param host - Host name; compared case-insensitively.
 * @returns `github` for github.com, `gitlab` for gitlab.com,
 *   `gitlab-self-hosted` when a dot-separated label starts with `gitlab`,
 *   otherwise `unknown`.
 */
export function detectPlatform(host: string): RemoteInfo['platform'] {
  const lower = host.toLowerCase();
  if (lower === 'github.com') return 'github';
  if (lower === 'gitlab.com') return 'gitlab';
  if (lower.split('.').some((label) => label.startsWith('gitlab'))) {
    return 'gitlab-self-hosted';
  }
  return 'unknown';
}

export async function getRemoteInfo(
  remoteName = 'origin',
  options?: { cwd?: string },
): Promise<RemoteInfo> {
  const result = await gitExec(['remote', 'get-url', remoteName], {
    cwd: options?.cwd,
  });
  return parseRemoteUrl(result.stdout.trim());
}
