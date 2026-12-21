import type { GitExecOptions } from '../../../types/index.js';

import { isAncestorOrEqual } from './is-ancestor-or-equal.js';

/** The ref a commit is judged against, and whether that ref is already known to contain it. */
export interface BaseRef {
  ref: string;
  /** True only for the remote HEAD, chosen because the commit is its ancestor. */
  containsCommit: boolean;
}

/**
 * Choose the ref to trace `sha` against: `refs/remotes/<remote>/HEAD` when `sha` is its
 * ancestor, otherwise `HEAD`.
 *
 * @param sha - commit being traced
 * @param remote - remote name whose HEAD is preferred
 * @param options - git working directory and timeout
 * @returns the ref; never throws
 */
export async function chooseBaseRef(
  sha: string,
  remote: string,
  options?: GitExecOptions,
): Promise<BaseRef> {
  const remoteHead = `refs/remotes/${remote}/HEAD`;
  return (await isAncestorOrEqual(sha, remoteHead, options))
    ? { ref: remoteHead, containsCommit: true }
    : { ref: 'HEAD', containsCommit: false };
}
