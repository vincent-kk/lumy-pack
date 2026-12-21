import { afterEach, describe, expect, it } from 'vitest';

import { RepoBuilder } from '../../../../__tests__/helpers/repo-builder.js';
import { analyzeBlameResults, executeBlame } from '../../blame.js';
import { getCosmeticDiff } from '../../detection/index.js';
import { parsePorcelainOutput } from '../blame-parser/index.js';
import { unquoteCPath } from '../unquote-c-path/index.js';

const BASIC_PORCELAIN = `abc1234567890123456789012345678901234567 10 10 1
author John Doe
author-mail <john@example.com>
author-time 1700000000
author-tz +0000
committer John Doe
committer-mail <john@example.com>
committer-time 1700000000
committer-tz +0000
summary Initial commit
filename src/index.ts
\tconst x = 42;`;

const RENAME_PORCELAIN = `def4567890123456789012345678901234567890 5 10 1
author Jane Doe
author-mail <jane@example.com>
author-time 1700100000
author-tz +0000
committer Jane Doe
committer-mail <jane@example.com>
committer-time 1700100000
committer-tz +0000
summary Rename file
previous abc1234567890123456789012345678901234567 src/old-name.ts
filename src/new-name.ts
\texport function hello() {}`;

const BOUNDARY_PORCELAIN = `^bc1234567890123456789012345678901234567 1 1 1
author Root
author-mail <root@example.com>
author-time 1600000000
author-tz +0000
committer Root
committer-mail <root@example.com>
committer-time 1600000000
committer-tz +0000
summary Root commit
boundary
filename README.md
\t# Hello`;

describe('parsePorcelainOutput', () => {
  it('parses basic porcelain output', () => {
    const results = parsePorcelainOutput(BASIC_PORCELAIN, 'src/index.ts');
    expect(results).toHaveLength(1);
    expect(results[0].commitHash).toBe(
      'abc1234567890123456789012345678901234567',
    );
    expect(results[0].author).toBe('John Doe');
    expect(results[0].authorEmail).toBe('john@example.com');
    expect(results[0].lineContent).toBe('const x = 42;');
  });

  it('converts author-time to ISO 8601 date', () => {
    const results = parsePorcelainOutput(BASIC_PORCELAIN, 'src/index.ts');
    expect(results[0].date).toMatch(/^\d{4}-\d{2}-\d{2}T/);
  });

  it('reports originalFile only when the blamed path differs from the requested file', () => {
    const same = parsePorcelainOutput(RENAME_PORCELAIN, 'src/new-name.ts');
    expect(same[0].originalFile).toBeUndefined();
    const other = parsePorcelainOutput(RENAME_PORCELAIN, 'src/other.ts');
    expect(other[0].originalFile).toBe('src/new-name.ts');
  });

  it('handles boundary commits (^ prefix)', () => {
    const results = parsePorcelainOutput(BOUNDARY_PORCELAIN, 'README.md');
    expect(results).toHaveLength(1);
    expect(results[0].commitHash).toHaveLength(40);
    expect(results[0].lineContent).toBe('# Hello');
  });

  it('parses multiple blame entries', () => {
    const multi = `${BASIC_PORCELAIN}\n${RENAME_PORCELAIN}`;
    const results = parsePorcelainOutput(multi, 'src/index.ts');
    expect(results).toHaveLength(2);
  });

  it('returns empty array for empty input', () => {
    expect(parsePorcelainOutput('', 'src/index.ts')).toEqual([]);
  });
});

const SHA_A = 'a'.repeat(40);
const SHA_B = 'b'.repeat(40);

const REPEATED_PORCELAIN = `${SHA_A} 1 1 2
author Ann
author-mail <ann@example.com>
author-time 1700000000
author-tz +0000
committer Ann
committer-mail <ann@example.com>
committer-time 1700000000
committer-tz +0000
summary first
previous ${SHA_B} src/old.ts
filename src/new.ts
\tline one
${SHA_A} 2 2
\tline two
${SHA_B} 1 3 1
author Bob
author-mail <bob@example.com>
author-time 1700000500
author-tz +0000
committer Bob
committer-mail <bob@example.com>
committer-time 1700000500
committer-tz +0000
summary root
boundary
filename src/new.ts
\tline three
${SHA_A} 3 4 1
\tline four
${SHA_B} 2 5 1
\tline five`;

describe('parsePorcelainOutput regression D1 / A1', () => {
  it('regression D1: repeated groups and continuation lines reuse commit info', () => {
    const r = parsePorcelainOutput(REPEATED_PORCELAIN, 'src/new.ts');
    expect(r).toHaveLength(5);
    for (const i of [0, 1, 3]) {
      expect(r[i].author).toBe('Ann');
      expect(r[i].authorEmail).toBe('ann@example.com');
      expect(r[i].date).toBe(r[0].date);
      expect(r[i].date).not.toBe('');
      expect(r[i].originalFile).toBe(r[0].originalFile);
    }
    expect(r[4].author).toBe('Bob');
    expect(r[4].authorEmail).toBe('bob@example.com');
  });

  it('regression D1: isBoundary is true for every line of a boundary commit and false otherwise', () => {
    const r = parsePorcelainOutput(REPEATED_PORCELAIN, 'src/new.ts');
    expect(r.map((x) => x.isBoundary)).toEqual([false, false, true, false, true]);
    const caret = parsePorcelainOutput(BOUNDARY_PORCELAIN, 'README.md');
    expect(caret[0].isBoundary).toBe(true);
  });

  it('regression A1: strips a leading ./ from the requested file before comparing', () => {
    const r = parsePorcelainOutput(BASIC_PORCELAIN, './src/index.ts');
    expect(r[0].originalFile).toBeUndefined();
  });

  it('regression A1: unquoteCPath decodes C-style quoted paths', () => {
    expect(unquoteCPath('"src/\\355\\225\\234\\352\\270\\200.ts"')).toBe(
      'src/한글.ts',
    );
    expect(unquoteCPath('"a\\tb\\"c\\\\d"')).toBe('a\tb"c\\d');
    expect(unquoteCPath('plain/path.ts')).toBe('plain/path.ts');
  });

  it('regression FIX-017: keeps a raw astral character inside a quoted path intact', () => {
    expect(unquoteCPath('"src/a\\"\u{1F600}b.ts"')).toBe('src/a"\u{1F600}b.ts');
  });
});

describe('executeBlame regression D1 / A1 on a real repository', () => {
  let repo: RepoBuilder | undefined;
  afterEach(async () => {
    await repo?.cleanup();
    repo = undefined;
  });

  const lines = (prefix: string, n = 10) =>
    Array.from({ length: n }, (_, i) => `${prefix}${i + 1}`).join('\n') + '\n';

  it('regression D1: full-file blame matches per-line -L n,n blame in change mode', async () => {
    repo = await RepoBuilder.create();
    repo.commit({ 'f.txt': lines('a') }, 'c1');
    const base = lines('a').split('\n');
    base[2] = 'changed3';
    base[3] = 'changed4';
    base[7] = 'changed8';
    repo.commit({ 'f.txt': base.join('\n') }, 'c2');
    const opts = { cwd: repo.path, mode: 'change' as const };
    const full = await executeBlame('f.txt', { start: 1, end: 10 }, opts);
    expect(full).toHaveLength(10);
    for (let n = 1; n <= 10; n++) {
      const [single] = await executeBlame('f.txt', { start: n, end: n }, opts);
      const { originalLine: _a, ...fullRest } = full[n - 1];
      const { originalLine: _b, ...singleRest } = single;
      expect(fullRest).toEqual(singleRest);
    }
  });

  it('regression A1: line changed before a rename reports the old path and a non-empty cosmetic diff', async () => {
    repo = await RepoBuilder.create();
    repo.commit({ 'src/old.ts': lines('x', 3) }, 'create');
    const changeSha = repo.commit(
      { 'src/old.ts': 'x1\nchanged line\nx3\n' },
      'change',
    );
    repo.moveFile('src/old.ts', 'src/new.ts', 'rename');
    const opts = { cwd: repo.path, mode: 'change' as const };
    const results = await executeBlame('src/new.ts', { start: 2, end: 2 }, opts);
    expect(results[0].commitHash).toBe(changeSha);
    expect(results[0].originalFile).toBe('src/old.ts');
    const stages = await analyzeBlameResults(results, 'src/new.ts', opts);
    expect(stages[0].isCosmetic).toBe(false);
    expect(stages[0].cosmeticReason).toBeUndefined();
    const diff = await getCosmeticDiff(
      changeSha,
      results[0].originalFile ?? 'src/new.ts',
      opts,
    );
    expect(diff).toContain('+changed line');
  });

  it('regression A1: a non-ASCII file name that was never renamed leaves originalFile undefined', async () => {
    repo = await RepoBuilder.create();
    repo.commit({ 'src/한글.ts': lines('k', 2) }, 'create');
    const opts = { cwd: repo.path, mode: 'change' as const };
    const results = await executeBlame('src/한글.ts', { start: 1, end: 2 }, opts);
    expect(results).toHaveLength(2);
    expect(results[0].originalFile).toBeUndefined();
    expect(results[1].originalFile).toBeUndefined();
  });
});
