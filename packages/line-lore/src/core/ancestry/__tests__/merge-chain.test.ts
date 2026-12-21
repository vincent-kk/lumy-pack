import { describe, expect, it } from 'vitest';

import type { AncestryGraph } from '../merge-chain/index.js';
import {
  buildMergeChain,
  locateOnChain,
  readMergeOwner,
} from '../merge-chain/index.js';

const C = 'c0';

function graphOf(...nodes: Array<[string, string[], string?]>): AncestryGraph {
  return new Map(
    nodes.map(([id, parents, subject]) => [id, { parents, subject: subject ?? '' }]),
  );
}

describe('locateOnChain', () => {
  it('is on-chain when the oldest first-parent commit has c as first parent', () => {
    const graph = graphOf(['m2', ['m1']], ['m1', [C]]);

    expect(locateOnChain(graph, C, false)).toEqual({ position: 'on-chain' });
  });

  it('is off-chain with the oldest chain commit when c is a later parent', () => {
    // main: base <- m1 (merges side) ; side: base <- C
    const graph = graphOf(['m2', ['m1']], ['m1', ['base', C]]);

    expect(locateOnChain(graph, C, false)).toEqual({
      position: 'off-chain',
      oldest: 'm1',
    });
  });

  it('is unknown when the graph has two tips', () => {
    const graph = graphOf(['t1', [C]], ['t2', [C]]);

    expect(locateOnChain(graph, C, true)).toEqual({ position: 'unknown' });
  });

  it('uses the ancestor proof only for an empty graph', () => {
    const empty: AncestryGraph = new Map();

    expect(locateOnChain(empty, C, true)).toEqual({ position: 'on-chain' });
    expect(locateOnChain(empty, C, false)).toEqual({ position: 'unknown' });
  });
});

describe('buildMergeChain', () => {
  it('lists merges outermost first, descending into the side that carries c', () => {
    // outer merges inner's branch; inner merges c's branch
    const graph = graphOf(
      ['outer', ['base', 'inner']],
      ['inner', ['base2', C]],
    );

    expect(buildMergeChain(graph, C, 'outer')).toEqual(['outer', 'inner']);
  });

  it('stops at a merge whose side parent is c itself', () => {
    const graph = graphOf(['outer', ['base', C]]);

    expect(buildMergeChain(graph, C, 'outer')).toEqual(['outer']);
  });

  it('stops at a single-parent commit', () => {
    const graph = graphOf(['squash', ['base']]);

    expect(buildMergeChain(graph, C, 'squash')).toEqual(['squash']);
  });

  it('skips a descent whose side has c on its first-parent chain', () => {
    // side's oldest first-parent commit has c as first parent, so no further merge is added
    const graph = graphOf(
      ['outer', ['base', 'side2']],
      ['side2', [C]],
    );

    expect(buildMergeChain(graph, C, 'outer')).toEqual(['outer']);
  });
});

describe('readMergeOwner', () => {
  it('reads the owner before the first slash', () => {
    expect(readMergeOwner('Merge pull request #5 from Acme/feat/x')).toBe('Acme');
  });

  it('returns null without a slash after the owner or for other subjects', () => {
    expect(readMergeOwner('Merge pull request #5 from feat-a')).toBeNull();
    expect(readMergeOwner("Merge branch 'a' into b")).toBeNull();
  });
});
