import type { RepoIdentity } from '../../../cache/index.js';
import { readMergeOwner } from '../../ancestry/index.js';

/**
 * Owner check for `Merge pull request #N from <owner>/<branch>` subjects.
 * Runs only when the repository owner is known and the repository is not `_local`.
 *
 * @param subject - merge commit subject
 * @param repoId - identity of the repository PR numbers are wanted for
 * @returns true when the subject's owner differs (case-insensitively) from the repository
 *   owner, or the subject names no owner; false when the owner matches or is unknown
 */
export function isForeignOwner(
  subject: string,
  repoId: RepoIdentity | undefined,
): boolean {
  if (!repoId?.owner || repoId.host === '_local') return false;
  return readMergeOwner(subject)?.toLowerCase() !== repoId.owner.toLowerCase();
}
