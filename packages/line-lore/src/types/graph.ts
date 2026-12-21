import type { TraceNode } from './pipeline.js';

export interface GraphOptions {
  type: 'pr' | 'issue';
  number: number;
  depth?: number;
  /** Git remote name to use for platform detection (default: 'origin') */
  remote?: string;
  /** Repository directory used for platform detection (default: process working directory) */
  cwd?: string;
}

export interface GraphResult {
  nodes: TraceNode[];
  edges: Array<{ from: string; to: string; relation: string }>;
}
