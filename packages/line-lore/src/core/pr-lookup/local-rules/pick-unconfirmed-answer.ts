import type { RepoIdentity } from '../../../cache/index.js';
import { extractPRFromMergeMessage } from '../../ancestry/index.js';
import type { PRLookupResult } from '../types/pr-lookup-result.js';

import { buildMessageAnswer } from './build-message-answer.js';
import { GITHUB_MERGE_SUBJECT } from './github-merge-subject.js';
import { isForeignOwner } from './is-foreign-owner.js';

/**
 * Last-resort answer when no confirmed rule matched: a number in the commit's own subject
 * (an unconfirmed `(#N)` or a refused `Merge pull request`), else the innermost refused chain number.
 *
 * @param sha - the commit
 * @param subject - subject of `sha`
 * @param platform - platform name restricting subject patterns
 * @param refusedInner - innermost chain answer the owner check refused, or null
 * @param repoId - repository identity for the owner check; may be undefined
 * @returns a `heuristic` answer, marked `refusedByOwnerCheck` when the number comes from a
 *   foreign-owner `Merge pull request` subject, or null when no number exists
 */
export function pickUnconfirmedAnswer(
  sha: string,
  subject: string,
  platform: string | undefined,
  refusedInner: PRLookupResult | null,
  repoId: RepoIdentity | undefined,
): PRLookupResult | null {
  const own = extractPRFromMergeMessage(subject, platform);
  if (own === null) return refusedInner;
  const answer = buildMessageAnswer(own, subject, sha, 'message', 'heuristic');
  return GITHUB_MERGE_SUBJECT.test(subject) && isForeignOwner(subject, repoId)
    ? { ...answer, refusedByOwnerCheck: true }
    : answer;
}
