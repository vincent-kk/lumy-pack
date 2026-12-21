import type { Confidence, PRInfo } from '../../../types/index.js';

/** Which strategy produced a PR answer. */
export type ResolvedVia = 'api' | 'ancestry' | 'message' | 'patch-id';

/** A PR answer together with the strategy and the confidence the strategy earns. */
export interface PRLookupResult extends PRInfo {
  resolvedVia: ResolvedVia;
  confidence: Confidence;
  /**
   * True when the number comes from a merge the owner check refused, so it may belong to
   * another repository; consumers must not build a PR URL for it from the local remote.
   */
  refusedByOwnerCheck?: boolean;
}
