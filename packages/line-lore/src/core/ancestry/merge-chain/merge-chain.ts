/** One commit of an ancestry graph: its parents (first parent first) and subject. */
export interface AncestryNode {
  parents: string[];
  subject: string;
}

/** Commits of `<c>..<base>` on an ancestry path, keyed by full SHA. */
export type AncestryGraph = Map<string, AncestryNode>;

/**
 * Where a commit sits relative to the base's first-parent chain.
 * `off-chain` carries `oldest`, the oldest commit of that chain that descends from the commit.
 */
export type ChainLocation =
  | { position: 'on-chain' }
  | { position: 'unknown' }
  | { position: 'off-chain'; oldest: string };

const MAX_DESCENT = 1000;
const MERGE_OWNER_PATTERN = /^Merge pull request #\d+ from ([^/\s]+)\//;

/**
 * Walk first parents from `start` while they stay inside the graph.
 *
 * @param graph - ancestry graph of `<c>..<base>`
 * @param start - SHA to start from
 * @returns the oldest graph commit on that walk, or null when `start` is not in the graph
 */
function oldestOnFirstParentWalk(
  graph: AncestryGraph,
  start: string,
): string | null {
  let current: string | undefined = start;
  let oldest: string | null = null;
  while (current && graph.has(current)) {
    oldest = current;
    current = graph.get(current)?.parents[0];
  }
  return oldest;
}

/**
 * Decide whether `sha` lies on the first-parent chain of the base the graph was read for.
 *
 * @param graph - ancestry graph of `<sha>..<base>`
 * @param sha - commit being located
 * @param isAncestorOfBase - whether `sha` is an ancestor of, or equal to, the base; only
 *   consulted when the graph is empty
 * @returns `unknown` when the graph has no single tip, or is empty and `sha` is not
 *   known to be an ancestor-or-equal of the base
 */
export function locateOnChain(
  graph: AncestryGraph,
  sha: string,
  isAncestorOfBase: boolean,
): ChainLocation {
  if (graph.size === 0) {
    return { position: isAncestorOfBase ? 'on-chain' : 'unknown' };
  }
  const parentsInGraph = new Set<string>();
  for (const node of graph.values()) {
    for (const parent of node.parents) parentsInGraph.add(parent);
  }
  const tips = [...graph.keys()].filter((id) => !parentsInGraph.has(id));
  if (tips.length !== 1) return { position: 'unknown' };

  const oldest = oldestOnFirstParentWalk(graph, tips[0]);
  if (oldest === null) return { position: 'unknown' };
  return graph.get(oldest)?.parents[0] === sha
    ? { position: 'on-chain' }
    : { position: 'off-chain', oldest };
}

/**
 * Build the merge chain that carried `sha` into the base, outermost first.
 * From each merge it descends through the first non-first parent that is `sha`
 * or still in the graph, stopping when `sha` is on that parent's first-parent chain.
 *
 * @param graph - ancestry graph of `<sha>..<base>`
 * @param sha - the commit being traced
 * @param oldest - the `oldest` commit of an `off-chain` location
 * @returns merge SHAs, outer to inner; at most 1000 descents
 */
export function buildMergeChain(
  graph: AncestryGraph,
  sha: string,
  oldest: string,
): string[] {
  const chain = [oldest];
  let current = oldest;
  for (let step = 0; step < MAX_DESCENT; step++) {
    const parents = graph.get(current)?.parents ?? [];
    if (parents.length < 2) break;
    const side = parents.slice(1).find((id) => id === sha || graph.has(id));
    if (!side || side === sha) break;
    const next = oldestOnFirstParentWalk(graph, side);
    if (next === null || graph.get(next)?.parents[0] === sha) break;
    chain.push(next);
    current = next;
  }
  return chain;
}

/**
 * Read the owner out of a GitHub merge subject.
 *
 * @param subject - commit subject
 * @returns the text between `from ` and the first `/` of `Merge pull request #N from <owner>/<branch>`,
 *   or null when the subject has another form or no `/` after the owner
 */
export function readMergeOwner(subject: string): string | null {
  return MERGE_OWNER_PATTERN.exec(subject)?.[1] ?? null;
}
