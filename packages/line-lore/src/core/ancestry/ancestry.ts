import { gitExec } from '../../git/index.js';
import type { GitExecOptions } from '../../types/index.js';

import type { AncestryGraph } from './merge-chain/index.js';

export const DEFAULT_ANCESTRY_TIMEOUT = 30_000;
const FIELD_SEPARATOR = '\x1f';

/** What `git log -1` reports about one commit. */
export interface CommitFacts {
  parents: string[];
  subject: string;
  committerName: string;
  committerEmail: string;
}

/** The ref a commit is judged against, and whether that ref is already known to contain it. */
export interface BaseRef {
  ref: string;
  /** True only for the remote HEAD, chosen because the commit is its ancestor. */
  containsCommit: boolean;
}

/**
 * Read parents, subject and committer of one commit with a single git process.
 *
 * @param sha - commit to read
 * @param options - git working directory and timeout
 * @returns the facts, or null when git fails or prints nothing
 */
export async function readCommitFacts(
  sha: string,
  options?: GitExecOptions,
): Promise<CommitFacts | null> {
  try {
    const result = await gitExec(
      ['log', '-1', '--no-show-signature', '--format=%P%x1f%s%x1f%cn%x1f%ce', sha],
      { cwd: options?.cwd, timeout: options?.timeout ?? 5_000 },
    );
    if (!result.stdout) return null;
    const [parents = '', subject = '', name = '', email = ''] =
      result.stdout.split(FIELD_SEPARATOR);
    return {
      parents: parents ? parents.split(' ') : [],
      subject,
      committerName: name,
      committerEmail: email,
    };
  } catch {
    return null;
  }
}

/**
 * Ask git whether `sha` is an ancestor of, or equal to, `ref`.
 *
 * @param sha - candidate ancestor
 * @param ref - ref to test against; may not exist
 * @param options - git working directory and timeout
 * @returns true on exit code 0; false on exit code 1, 128 (missing ref) or any git failure
 */
export async function isAncestorOrEqual(
  sha: string,
  ref: string,
  options?: GitExecOptions,
): Promise<boolean> {
  try {
    const result = await gitExec(['merge-base', '--is-ancestor', sha, ref], {
      cwd: options?.cwd,
      timeout: options?.timeout ?? 5_000,
      allowExitCodes: [1, 128],
    });
    return result.exitCode === 0;
  } catch {
    return false;
  }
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

/**
 * Read `git log --ancestry-path <sha>..<ref>` into an in-memory graph with one git process.
 *
 * @param sha - commit being traced
 * @param ref - ref the commit is traced against
 * @param options - git working directory; `timeout` defaults to {@link DEFAULT_ANCESTRY_TIMEOUT}
 * @returns the graph, empty when `sha` is not an ancestor of `ref`; null when git fails or
 *   times out, so a partial or missing read is never taken for real history
 */
export async function readAncestryGraph(
  sha: string,
  ref: string,
  options?: GitExecOptions,
): Promise<AncestryGraph | null> {
  const graph: AncestryGraph = new Map();
  try {
    const result = await gitExec(
      [
        'log',
        '--ancestry-path',
        '--no-show-signature',
        '--format=%H%x1f%P%x1f%s',
        `${sha}..${ref}`,
      ],
      { cwd: options?.cwd, timeout: options?.timeout ?? DEFAULT_ANCESTRY_TIMEOUT },
    );
    for (const line of result.stdout.split('\n')) {
      if (!line) continue;
      const [id, parents = '', subject = ''] = line.split(FIELD_SEPARATOR);
      graph.set(id, { parents: parents ? parents.split(' ') : [], subject });
    }
  } catch {
    return null;
  }
  return graph;
}

/**
 * Extract a PR number from a commit subject.
 *
 * @param subject - commit subject
 * @param platform - restricts the GitLab pattern to GitLab platforms when given
 * @returns the PR number, or null when no known pattern matches
 */
export function extractPRFromMergeMessage(
  subject: string,
  platform?: string,
): number | null {
  // "Merge pull request #123 from ..." (GitHub merge commit)
  const ghMatch = /Merge pull request #(\d+)/.exec(subject);
  if (ghMatch) return parseInt(ghMatch[1], 10);

  // "feat: something (#123)" (squash merge convention — universal across platforms)
  const squashMatch = /\(#(\d+)\)\s*$/.exec(subject);
  if (squashMatch) return parseInt(squashMatch[1], 10);

  // "See merge request group/project!123" (GitLab merge commit)
  // Requires full "See merge request" prefix to prevent false positives
  // on commit messages ending with "!N" (e.g., "breaking change!5")
  if (!platform || platform === 'gitlab' || platform === 'gitlab-self-hosted') {
    const glMatch = /See merge request\s+\S*!(\d+)\s*$/.exec(subject);
    if (glMatch) return parseInt(glMatch[1], 10);
  }

  // "Merged PR 99: Add feature" (Azure DevOps merge commit)
  const adoMatch = /Merged PR (\d+):/.exec(subject);
  if (adoMatch) return parseInt(adoMatch[1], 10);

  return null;
}
