import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { RepoBuilder } from '../../../../__tests__/helpers/repo-builder.js';
import { getCosmeticDiff } from '../cosmetic-detector/index.js';

describe('getCosmeticDiff on a real repository', () => {
  let repo: RepoBuilder;
  let root: string;

  beforeAll(async () => {
    repo = await RepoBuilder.create();
    root = repo.commit({ 'a.ts': 'one\n' }, 'root');
    repo.commit({ 'a.ts': 'one\ntwo\n' }, 'normal');
  });

  afterAll(async () => {
    await repo.cleanup();
  });

  it('regression D8: root commit yields a non-empty creation diff', async () => {
    const diff = await getCosmeticDiff(root, 'a.ts', { cwd: repo.path });
    expect(diff).not.toBe('');
    expect(diff).toContain('+one');
  });
});
