import { extractPRFromMergeMessage } from '../../ancestry/index.js';
import type { PRLookupResult } from '../pr-lookup-result.js';

import { buildMessageAnswer } from './build-message-answer.js';

/**
 * Last-resort answer when no confirmed rule matched: a number in the commit's own subject
 * (an unconfirmed `(#N)` or a refused `Merge pull request`), else the innermost refused chain number.
 *
 * @param sha - the commit
 * @param subject - subject of `sha`
 * @param platform - platform name restricting subject patterns
 * @param refusedInner - innermost chain answer the owner check refused, or null
 * @returns a `heuristic` answer, or null when no number exists
 */
export function pickUnconfirmedAnswer(
  sha: string,
  subject: string,
  platform: string | undefined,
  refusedInner: PRLookupResult | null,
): PRLookupResult | null {
  const own = extractPRFromMergeMessage(subject, platform);
  return own === null
    ? refusedInner
    : buildMessageAnswer(own, subject, sha, 'message', 'heuristic');
}
