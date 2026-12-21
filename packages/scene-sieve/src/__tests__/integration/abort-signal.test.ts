import { execFile } from 'node:child_process';
import type { ChildProcess } from 'node:child_process';
import { mkdtemp, readdir, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { promisify } from 'node:util';

import { path as ffprobePath } from '@ffprobe-installer/ffprobe';
import ffmpegPath from 'ffmpeg-static';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

import { TEMP_BASE_DIR, WORKSPACE_PREFIX } from '../../core/constants/workspace-layout.js';
import { extractScenes } from '../../index.js';
import type { SieveOptions } from '../../types/index.js';

/** Every tool the pipeline spawned in the current test, and a hook run on each spawn. */
const tools = vi.hoisted(() => ({
  spawned: [] as Array<{ file: string; subprocess: ChildProcess }>,
  onSpawn: undefined as ((file: string) => void) | undefined,
}));

/** Makes workspace cleanup fail like a busy filesystem when set. */
const cleanup = vi.hoisted(() => ({ fail: false }));

vi.mock('execa', async (importOriginal) => {
  const actual = await importOriginal<typeof import('execa')>();
  return {
    ...actual,
    execa: (file: string, args: readonly string[], options?: import('execa').Options) => {
      const subprocess = actual.execa(file, args, options);
      tools.spawned.push({ file, subprocess });
      subprocess.once('spawn', () => tools.onSpawn?.(file));
      return subprocess;
    },
  };
});

vi.mock('node:fs/promises', async (importOriginal) => {
  const actual = await importOriginal<typeof import('node:fs/promises')>();
  return {
    ...actual,
    rm: async (...args: Parameters<typeof actual.rm>) => {
      if (cleanup.fail) throw new Error('EBUSY: simulated cleanup failure');
      return actual.rm(...args);
    },
  };
});

/** Abort must settle within the 2000 ms force-kill bound plus scheduling slack. */
const PROMPT_REJECTION_MS = 3000;

const runFile = promisify(execFile);
let fixtureDir: string;
let gifPath: string;
let mp4Path: string;

async function workspaceDirs(): Promise<Set<string>> {
  const entries = await readdir(TEMP_BASE_DIR);
  return new Set(entries.filter((entry) => entry.startsWith(WORKSPACE_PREFIX)));
}

/**
 * Run the pipeline and wait for its rejection.
 * @param options - Pipeline options carrying the signal under test.
 * @param abortedAt - Reads the abort time, recorded by the abort trigger.
 * @returns The rejection value, the milliseconds from abort to rejection, and new workspaces.
 */
async function runUntilRejected(options: SieveOptions, abortedAt: () => number) {
  const before = await workspaceDirs();
  const rejection = await extractScenes(options).then(
    () => new Error('pipeline resolved instead of rejecting'),
    (error: unknown) => error,
  );
  const elapsedMs = performance.now() - abortedAt();
  const after = await workspaceDirs();
  const leftovers = [...after].filter((entry) => !before.has(entry));
  return { rejection, elapsedMs, leftovers };
}

/** Abort `controller` with `reason` as soon as a tool named `file` has spawned. */
function abortOnSpawn(controller: AbortController, file: string, reason?: unknown) {
  let abortedAt = Number.NaN;
  tools.onSpawn = (spawnedFile) => {
    if (spawnedFile !== file || controller.signal.aborted) return;
    abortedAt = performance.now();
    controller.abort(reason);
  };
  return () => abortedAt;
}

function expectEveryToolExited(): void {
  for (const { subprocess } of tools.spawned) {
    expect(subprocess.exitCode !== null || subprocess.signalCode !== null).toBe(true);
    expect(() => process.kill(subprocess.pid!, 0)).toThrow();
  }
}

function spawnedFiles(): string[] {
  return tools.spawned.map(({ file }) => file);
}

beforeAll(async () => {
  fixtureDir = await mkdtemp(join(tmpdir(), 'scene-sieve-integration-abort-'));
  gifPath = join(fixtureDir, 'clip.gif');
  mp4Path = join(fixtureDir, 'clip.mp4');
  const source = ['-y', '-f', 'lavfi', '-i'];
  await runFile(ffmpegPath!, [...source, 'testsrc=size=160x120:rate=10', '-t', '3', gifPath]);
  await runFile(ffmpegPath!, [...source, 'testsrc=size=320x240:rate=10', '-t', '4', '-pix_fmt', 'yuv420p', mp4Path]);
});

afterAll(async () => {
  await rm(fixtureDir, { recursive: true, force: true });
});

beforeEach(() => {
  tools.spawned.length = 0;
  tools.onSpawn = undefined;
  cleanup.fail = false;
});

describe('extractScenes abort — single path (GIF)', () => {
  it('stops FFmpeg during extraction and rejects with the default AbortError', async () => {
    const controller = new AbortController();
    const abortedAt = abortOnSpawn(controller, ffmpegPath!);

    const { rejection, elapsedMs, leftovers } = await runUntilRejected(
      { mode: 'file', inputPath: gifPath, outputPath: join(fixtureDir, 'out-gif'), signal: controller.signal },
      abortedAt,
    );

    expect(rejection).toBe(controller.signal.reason);
    expect(rejection).toBeInstanceOf(DOMException);
    expect(rejection).toMatchObject({ name: 'AbortError' });
    expect(elapsedMs).toBeLessThan(PROMPT_REJECTION_MS);
    expect(spawnedFiles()).toEqual([ffprobePath, ffmpegPath]);
    expectEveryToolExited();
    expect(leftovers).toEqual([]);
  });

  it('stops ffprobe and never starts FFmpeg', async () => {
    const controller = new AbortController();
    const abortedAt = abortOnSpawn(controller, ffprobePath);

    const { rejection, elapsedMs, leftovers } = await runUntilRejected(
      { mode: 'file', inputPath: gifPath, outputPath: join(fixtureDir, 'out-gif'), signal: controller.signal },
      abortedAt,
    );

    expect(rejection).toBe(controller.signal.reason);
    expect(elapsedMs).toBeLessThan(PROMPT_REJECTION_MS);
    expect(spawnedFiles()).toEqual([ffprobePath]);
    expectEveryToolExited();
    expect(leftovers).toEqual([]);
  });

  it('stops analysis at the next batch after an abort', async () => {
    const controller = new AbortController();
    let abortedAt = Number.NaN;
    const analyzing: number[] = [];

    const { rejection, elapsedMs, leftovers } = await runUntilRejected(
      {
        mode: 'file',
        inputPath: gifPath,
        outputPath: join(fixtureDir, 'out-gif'),
        signal: controller.signal,
        onProgress: (phase, percent) => {
          if (phase !== 'ANALYZING') return;
          analyzing.push(percent);
          if (percent < 100 && !controller.signal.aborted) {
            abortedAt = performance.now();
            controller.abort();
          }
        },
      },
      () => abortedAt,
    );

    expect(rejection).toBe(controller.signal.reason);
    expect(analyzing).toHaveLength(1);
    expect(analyzing[0]).toBeLessThan(100);
    expect(elapsedMs).toBeLessThan(PROMPT_REJECTION_MS);
    expectEveryToolExited();
    expect(leftovers).toEqual([]);
  });
});

describe('extractScenes abort — split path (MP4 longer than maxSegmentDuration)', () => {
  const splitOptions = {
    mode: 'file' as const,
    maxSegmentDuration: 1,
    concurrency: 2,
  };

  it('stops every started segment, starts no further segment, and passes the caller reason through', async () => {
    const controller = new AbortController();
    const reason = new Error('caller stopped the run');
    const abortedAt = abortOnSpawn(controller, ffmpegPath!, reason);

    const { rejection, elapsedMs, leftovers } = await runUntilRejected(
      { ...splitOptions, inputPath: mp4Path, outputPath: join(fixtureDir, 'out-mp4'), signal: controller.signal },
      abortedAt,
    );

    expect(rejection).toBe(reason);
    expect(elapsedMs).toBeLessThan(PROMPT_REJECTION_MS);
    const segmentRuns = spawnedFiles().filter((file) => file === ffmpegPath);
    expect(segmentRuns.length).toBeGreaterThanOrEqual(1);
    expect(segmentRuns.length).toBeLessThanOrEqual(splitOptions.concurrency);
    expectEveryToolExited();
    expect(leftovers).toEqual([]);
  });

  it('keeps the abort reason when workspace cleanup fails', async () => {
    cleanup.fail = true;
    const controller = new AbortController();
    const abortedAt = abortOnSpawn(controller, ffmpegPath!);

    const { rejection, leftovers } = await runUntilRejected(
      { ...splitOptions, inputPath: mp4Path, outputPath: join(fixtureDir, 'out-mp4'), signal: controller.signal },
      abortedAt,
    );
    cleanup.fail = false;
    for (const entry of leftovers) {
      await rm(join(TEMP_BASE_DIR, entry), { recursive: true, force: true });
    }

    expect(rejection).toBe(controller.signal.reason);
    expect(leftovers).toHaveLength(1);
    expectEveryToolExited();
  });
});

describe('extractScenes abort — already aborted signal', () => {
  it.each([
    ['GIF single path', () => gifPath],
    ['MP4 split path', () => mp4Path],
  ])('%s rejects without spawning a tool or creating a workspace', async (_label, input) => {
    const controller = new AbortController();
    controller.abort();
    const before = await workspaceDirs();

    const rejection = await extractScenes({
      mode: 'file',
      inputPath: input(),
      maxSegmentDuration: 1,
      signal: controller.signal,
    }).catch((error: unknown) => error);

    expect(rejection).toBe(controller.signal.reason);
    expect(tools.spawned).toEqual([]);
    expect([...(await workspaceDirs())].filter((entry) => !before.has(entry))).toEqual([]);
  });
});
