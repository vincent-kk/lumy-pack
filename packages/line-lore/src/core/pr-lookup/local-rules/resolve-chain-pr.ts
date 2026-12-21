import type { RepoIdentity } from '../../../cache/index.js';
import type { PlatformAdapter } from '../../../types/index.js';
import type { AncestryGraph } from '../../ancestry/index.js';
import { extractPRFromMergeMessage } from '../../ancestry/index.js';
import type { PRLookupResult } from '../types/pr-lookup-result.js';

import { buildMessageAnswer } from './build-message-answer.js';
import { GITHUB_MERGE_SUBJECT } from './github-merge-subject.js';
import { isForeignOwner } from './is-foreign-owner.js';

/** Upper bound on `getPRForCommit` calls for chain merges in one lookup. */
const MAX_CHAIN_API_CALLS = 10;

/** Result of walking a merge chain: the accepted answer and the innermost refused merge as a `heuristic` answer. */
export interface ChainResolution {
  answer: PRLookupResult | null;
  refusedInner: PRLookupResult | null;
}

/**
 * Find the PR for a commit from the merges that carried it into the base.
 * Walks the chain innermost first. Each merge is first confirmed through the adapter when it
 * returns a merged PR; otherwise a numbered merge answers with its number. A non-outermost
 * `Merge pull request #N from <owner>/` merge from another owner that the adapter does not
 * confirm is refused.
 *
 * @param graph - ancestry graph the chain was built from
 * @param chain - merge SHAs, outermost first
 * @param adapter - platform adapter, or null for local-only operation
 * @param repoId - repository identity for the owner check; may be undefined
 * @param platform - platform name restricting subject patterns
 * @returns the answer (`exact` when the adapter confirmed it, `structural` for the innermost
 *   merge, `heuristic` for an outer one) or null, plus the innermost refused merge as a `heuristic`
 *   answer marked `refusedByOwnerCheck`
 */
export async function resolveChainPR(
  graph: AncestryGraph,
  chain: string[],
  adapter: PlatformAdapter | null,
  repoId: RepoIdentity | undefined,
  platform: string | undefined,
): Promise<ChainResolution> {
  let callsLeft = MAX_CHAIN_API_CALLS;
  let refusedInner: PRLookupResult | null = null;
  for (let i = chain.length - 1; i >= 0; i--) {
    const mergeSha = chain[i];
    const subject = graph.get(mergeSha)?.subject ?? '';
    const number = extractPRFromMergeMessage(subject, platform);
    const refused =
      number !== null &&
      i > 0 &&
      GITHUB_MERGE_SUBJECT.test(subject) &&
      isForeignOwner(subject, repoId);
    if (adapter && callsLeft > 0) {
      callsLeft--;
      const confirmed = await adapter.getPRForCommit(mergeSha);
      if (confirmed?.mergedAt) {
        return {
          answer: {
            ...confirmed,
            resolvedVia: 'ancestry',
            confidence: 'exact',
          },
          refusedInner,
        };
      }
    }
    if (refused) {
      refusedInner ??= {
        ...buildMessageAnswer(number, subject, mergeSha, 'ancestry', 'heuristic'),
        refusedByOwnerCheck: true,
      };
      continue;
    }
    if (number !== null) {
      const confidence = i === chain.length - 1 ? 'structural' : 'heuristic';
      return {
        answer: buildMessageAnswer(
          number,
          subject,
          mergeSha,
          'ancestry',
          confidence,
        ),
        refusedInner,
      };
    }
  }
  return { answer: null, refusedInner };
}
