import { execFileSync } from 'node:child_process';

import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { RepoBuilder } from '../../../__tests__/helpers/repo-builder.js';
import { computePatchId } from '../patch-id.js';

function expectedPatchId(cwd: string, gitArgs: string[]): string {
  const diff = execFileSync('git', gitArgs, { cwd, encoding: 'utf-8' });
  const out = execFileSync('git', ['patch-id', '--stable'], {
    cwd,
    input: diff,
    encoding: 'utf-8',
  });
  return out.trim().split(/\s+/)[0];
}

describe('computePatchId on real repositories', () => {
  let repo: RepoBuilder;
  let root: string;
  let normal: string;
  let merge: string;

  beforeAll(async () => {
    repo = await RepoBuilder.create();
    root = repo.commit({ 'a.ts': 'one\n' }, 'root');
    normal = repo.commit({ 'a.ts': 'one\ntwo\n' }, 'normal');
    repo.branch('feature');
    repo.commit({ 'b.ts': 'feature\n' }, 'feature work');
    repo.checkout('main');
    merge = repo.merge('feature');
  });

  afterAll(async () => {
    await repo.cleanup();
  });

  it('regression D8: root commit has a patch-id', async () => {
    const result = await computePatchId(root, {
      cwd: repo.path,
      noCache: true,
    });
    expect(result).not.toBeNull();
    expect(result).toBe(
      expectedPatchId(repo.path, ['show', '--format=', root]),
    );
  });

  it('regression D8: root commit has a patch-id when log.showRoot is false', async () => {
    const quiet = await RepoBuilder.create();
    try {
      const quietRoot = quiet.commit({ 'a.ts': 'one\n' }, 'root');
      quiet.run('config', 'log.showRoot', 'false');
      const result = await computePatchId(quietRoot, {
        cwd: quiet.path,
        noCache: true,
      });
      expect(result).not.toBeNull();
    } finally {
      await quiet.cleanup();
    }
  });

  it('regression D8: normal commit matches diff against its parent', async () => {
    const result = await computePatchId(normal, {
      cwd: repo.path,
      noCache: true,
    });
    expect(result).toBe(
      expectedPatchId(repo.path, ['diff', `${normal}^..${normal}`]),
    );
  });

  it('regression D8: merge commit matches diff against its first parent', async () => {
    const result = await computePatchId(merge, {
      cwd: repo.path,
      noCache: true,
    });
    expect(result).toBe(
      expectedPatchId(repo.path, ['diff', `${merge}^..${merge}`]),
    );
  });
});
