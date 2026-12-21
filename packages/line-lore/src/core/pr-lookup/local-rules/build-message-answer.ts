import type { Confidence } from '../../../types/index.js';
import type { PRLookupResult, ResolvedVia } from '../types/pr-lookup-result.js';

/**
 * Build a PR answer that rests on a commit subject alone (no API data).
 *
 * @param number - PR number read from the subject
 * @param subject - the subject; becomes the title
 * @param mergeCommit - SHA of the commit that carries the subject
 * @param resolvedVia - strategy label for the answer
 * @param confidence - confidence the rule earns
 * @returns an answer with empty author, url and base branch
 */
export function buildMessageAnswer(
  number: number,
  subject: string,
  mergeCommit: string,
  resolvedVia: ResolvedVia,
  confidence: Confidence,
): PRLookupResult {
  return {
    number,
    title: subject,
    author: '',
    url: '',
    mergeCommit,
    baseBranch: '',
    resolvedVia,
    confidence,
  };
}
