import { gitExec } from '../../../git/index.js';
import type { GitExecOptions } from '../../../types/index.js';

import type { AncestryGraph } from '../merge-chain/index.js';

import { FIELD_SEPARATOR } from './field-separator.js';

/** Default timeout in milliseconds for the ancestry-path git read. */
export const DEFAULT_ANCESTRY_TIMEOUT = 30_000;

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
