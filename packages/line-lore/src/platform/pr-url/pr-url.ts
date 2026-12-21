import type { RemoteInfo } from '../../types/index.js';

/**
 * Builds the web URL of a pull request (GitHub style) or merge request
 * (GitLab style) from the remote it was merged on.
 *
 * @param remote - Remote info; `platform` selects the URL shape.
 * @param prNumber - Pull request number or merge request IID.
 * @returns `https://<host>/<owner>/<repo>/-/merge_requests/<n>` for `gitlab`
 * and `gitlab-self-hosted`, otherwise `https://<host>/<owner>/<repo>/pull/<n>`.
 */
export function buildPullRequestUrl(
  remote: RemoteInfo,
  prNumber: number,
): string {
  const base = `https://${remote.host}/${remote.owner}/${remote.repo}`;
  return remote.platform === 'gitlab' ||
    remote.platform === 'gitlab-self-hosted'
    ? `${base}/-/merge_requests/${prNumber}`
    : `${base}/pull/${prNumber}`;
}
