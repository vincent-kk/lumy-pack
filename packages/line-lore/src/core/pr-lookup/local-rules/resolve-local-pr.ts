import type { RepoIdentity } from '../../../cache/index.js';
import type { GitExecOptions, PlatformAdapter } from '../../../types/index.js';
import type { ChainLocation } from '../../ancestry/index.js';
import {
  buildMergeChain,
  chooseBaseRef,
  isAncestorOrEqual,
  locateOnChain,
  readAncestryGraph,
  readCommitFacts,
} from '../../ancestry/index.js';
import type { PRLookupResult } from '../types/pr-lookup-result.js';

import { answerFromGitHubSquash } from './answer-from-github-squash.js';
import { answerFromOwnMerge } from './answer-from-own-merge.js';
import { pickUnconfirmedAnswer } from './pick-unconfirmed-answer.js';
import { resolveChainPR } from './resolve-chain-pr.js';

/** Everything the local rules read besides the commit itself. */
export interface LocalRuleContext {
  /** git working directory, timeout and warning sink */
  exec: GitExecOptions;
  /** remote whose HEAD is the preferred base */
  remote: string;
  /** repository whose owner the owner check compares against; `_local` skips the check */
  repoId?: RepoIdentity;
  /** platform type, which limits GitLab merge-subject patterns to GitLab platforms */
  platform?: string;
  /** deep mode prefers patch-id over unconfirmed answers */
  deep: boolean;
}

/** What the local rules decided. */
export interface LocalRuleOutcome {
  /** An answer to return now. */
  answer: PRLookupResult | null;
  /** An unconfirmed answer to return only when patch-id finds nothing (deep mode). */
  deferred: PRLookupResult | null;
  /** True when no merge chain carried the commit, so patch-id may add information. */
  chainEmpty: boolean;
}

/**
 * Decide the PR of a commit from git history alone (L3g): GitHub-committed `(#N)`,
 * `Merge pull request #N` on the commit itself, the merge chain that carried it into the
 * base, then unconfirmed fallbacks. The base is `refs/remotes/<remote>/HEAD` when the commit
 * is its ancestor, otherwise `HEAD`.
 *
 * @param sha - commit to resolve
 * @param adapter - platform adapter used to confirm chain merges; null skips confirmation
 * @param context - git options, remote name, repository identity, platform and deep flag
 * @returns the outcome; a failed git read leaves the chain position unknown instead of throwing
 */
export async function resolveLocalPR(
  sha: string,
  adapter: PlatformAdapter | null,
  context: LocalRuleContext,
): Promise<LocalRuleOutcome> {
  const facts = await readCommitFacts(sha, context.exec);
  const subject = facts?.subject ?? '';
  const squash = answerFromGitHubSquash(sha, facts);
  if (squash) return { answer: squash, deferred: null, chainEmpty: true };

  const base = await chooseBaseRef(sha, context.remote, context.exec);
  const graph = await readAncestryGraph(sha, base.ref, context.exec);
  const location: ChainLocation = graph
    ? locateOnChain(
        graph,
        sha,
        graph.size > 0 ||
          base.containsCommit ||
          (await isAncestorOrEqual(sha, 'HEAD', context.exec)),
      )
    : { position: 'unknown' };
  const chainEmpty = location.position !== 'off-chain';

  const own = answerFromOwnMerge(sha, subject, location, context.repoId);
  if (own) return { answer: own, deferred: null, chainEmpty };

  let refusedInner: PRLookupResult | null = null;
  if (graph && location.position === 'off-chain') {
    const chain = buildMergeChain(graph, sha, location.oldest);
    const resolved = await resolveChainPR(
      graph,
      chain,
      adapter,
      context.repoId,
      context.platform,
    );
    refusedInner = resolved.refusedInner;
    if (resolved.answer) {
      return context.deep && !resolved.answer.mergedAt
        ? { answer: null, deferred: resolved.answer, chainEmpty }
        : { answer: resolved.answer, deferred: null, chainEmpty };
    }
  }

  const unconfirmed = pickUnconfirmedAnswer(
    sha,
    subject,
    context.platform,
    refusedInner,
    context.repoId,
  );
  return context.deep
    ? { answer: null, deferred: unconfirmed, chainEmpty }
    : { answer: unconfirmed, deferred: null, chainEmpty };
}
