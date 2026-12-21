import type { RepoIdentity } from '../../../cache/index.js';
import type { ChainLocation } from '../../ancestry/index.js';
import type { PRLookupResult } from '../types/pr-lookup-result.js';

import { buildMessageAnswer } from './build-message-answer.js';
import { GITHUB_MERGE_SUBJECT } from './github-merge-subject.js';
import { isForeignOwner } from './is-foreign-owner.js';

/**
 * Accept the number of a commit that is itself a `Merge pull request #N from` merge.
 * Off the base's first-parent chain the owner check applies.
 *
 * @param sha - the commit
 * @param subject - subject of `sha`
 * @param location - where `sha` sits relative to the base chain
 * @param repoId - repository identity for the owner check; may be undefined
 * @returns an answer (`exact` on the chain, `structural` off it after the owner check,
 *   `heuristic` when the position is unknown), or null when the subject has another form
 *   or the owner check refuses it
 */
export function answerFromOwnMerge(
  sha: string,
  subject: string,
  location: ChainLocation,
  repoId: RepoIdentity | undefined,
): PRLookupResult | null {
  const number = GITHUB_MERGE_SUBJECT.exec(subject)?.[1];
  if (!number) return null;
  if (location.position === 'off-chain' && isForeignOwner(subject, repoId)) {
    return null;
  }
  const confidence = { 'on-chain': 'exact', 'off-chain': 'structural', unknown: 'heuristic' } as const;
  return buildMessageAnswer(
    Number(number),
    subject,
    sha,
    'message',
    confidence[location.position],
  );
}
