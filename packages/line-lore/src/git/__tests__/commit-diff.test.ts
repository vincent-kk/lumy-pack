import { describe, expect, it } from 'vitest';

import { commitDiffArgs } from '../commit-diff/index.js';

describe('commitDiffArgs', () => {
  it('builds a first-parent show command without paths', () => {
    expect(commitDiffArgs('abc123')).toEqual([
      'show',
      '--root',
      '--format=',
      '-m',
      '--first-parent',
      'abc123',
      '--',
    ]);
  });

  it('appends the paths after the separator', () => {
    expect(commitDiffArgs('abc123', ['a.ts', 'b.ts'])).toEqual([
      'show',
      '--root',
      '--format=',
      '-m',
      '--first-parent',
      'abc123',
      '--',
      'a.ts',
      'b.ts',
    ]);
  });
});
