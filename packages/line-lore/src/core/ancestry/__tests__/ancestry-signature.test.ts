import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { RepoBuilder } from '../../../__tests__/helpers/repo-builder.js';
import { readAncestryGraph } from '../git-reads/read-ancestry-graph.js';
import { readCommitFacts } from '../git-reads/read-commit-facts.js';
import { locateOnChain } from '../merge-chain/index.js';

describe('ancestry reads with log.showSignature=true and a signed merge', () => {
  let repo: RepoBuilder;
  let keyDir: string;
  let root: string;
  let featureCommit: string;
  let signedMerge: string;

  beforeAll(async () => {
    keyDir = mkdtempSync(join(tmpdir(), 'line-lore-sigkey-'));
    const key = join(keyDir, 'key');
    execFileSync('ssh-keygen', ['-t', 'ed25519', '-N', '', '-q', '-f', key]);

    repo = await RepoBuilder.create();
    root = repo.commit({ 'a.ts': 'one\n' }, 'root');
    repo.branch('feature');
    featureCommit = repo.commit({ 'b.ts': 'feature\n' }, 'feature work');
    repo.checkout('main');
    repo.commit({ 'c.ts': 'main\n' }, 'main work');
    repo.run(
      '-c',
      'gpg.format=ssh',
      '-c',
      `user.signingkey=${key}.pub`,
      'merge',
      '--no-ff',
      '-S',
      'feature',
      '-m',
      'Merge pull request #7 from owner/feature',
    );
    signedMerge = repo.getHead();
    repo.commit({ 'd.ts': 'after\n' }, 'after merge');
    repo.run('config', 'log.showSignature', 'true');
  });

  afterAll(async () => {
    await repo.cleanup();
    rmSync(keyDir, { recursive: true, force: true });
  });

  it('regression DEF-1: readAncestryGraph returns only commit nodes', async () => {
    const graph = await readAncestryGraph(featureCommit, 'HEAD', {
      cwd: repo.path,
    });

    expect(graph).not.toBeNull();
    expect([...graph!.keys()].every((id) => /^[0-9a-f]{40}$/.test(id))).toBe(
      true,
    );
    expect(graph!.get(signedMerge)?.subject).toBe(
      'Merge pull request #7 from owner/feature',
    );
  });

  it('regression DEF-1: locateOnChain judges an off-chain commit as off-chain', async () => {
    const graph = await readAncestryGraph(featureCommit, 'HEAD', {
      cwd: repo.path,
    });

    expect(locateOnChain(graph!, featureCommit, true)).toEqual({
      position: 'off-chain',
      oldest: signedMerge,
    });
  });

  it('regression DEF-1: locateOnChain judges an on-chain commit as on-chain', async () => {
    const graph = await readAncestryGraph(root, 'HEAD', { cwd: repo.path });

    expect(locateOnChain(graph!, root, true)).toEqual({ position: 'on-chain' });
  });

  it('regression DEF-1: readCommitFacts reads clean parents of a signed merge', async () => {
    const facts = await readCommitFacts(signedMerge, { cwd: repo.path });

    expect(facts?.parents).toHaveLength(2);
    expect(facts!.parents.every((p) => /^[0-9a-f]{40}$/.test(p))).toBe(true);
    expect(facts?.subject).toBe('Merge pull request #7 from owner/feature');
  });
});
