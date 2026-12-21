import type { Confidence, PRInfo } from '../../types/index.js';

/** Which strategy produced a PR answer. */
export type ResolvedVia = 'api' | 'ancestry' | 'message' | 'patch-id';

/** A PR answer together with the strategy and the confidence the strategy earns. */
export interface PRLookupResult extends PRInfo {
  resolvedVia: ResolvedVia;
  confidence: Confidence;
}
