import type { CommitFacts } from '../../ancestry/index.js';
import type { PRLookupResult } from '../types/pr-lookup-result.js';

import { buildMessageAnswer } from './build-message-answer.js';

const TRAILING_PR_NUMBER = /\(#(\d+)\)\s*$/;

/**
 * Accept the `(#N)` ending of a subject only when GitHub itself committed the commit
 * (committer `GitHub <noreply@github.com>`); a human-committed `(#N)` may name an issue.
 *
 * @param sha - the commit
 * @param facts - committer and subject of `sha`; null when git could not read them
 * @returns an `exact` answer, or null when the subject or the committer does not qualify
 */
export function answerFromGitHubSquash(
  sha: string,
  facts: CommitFacts | null,
): PRLookupResult | null {
  const number = TRAILING_PR_NUMBER.exec(facts?.subject ?? '')?.[1];
  const byGitHub =
    facts?.committerName === 'GitHub' &&
    facts.committerEmail === 'noreply@github.com';
  if (!facts || !number || !byGitHub) return null;
  return buildMessageAnswer(Number(number), facts.subject, sha, 'message', 'exact');
}
