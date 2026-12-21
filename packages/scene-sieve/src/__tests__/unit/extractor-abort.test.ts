import { readdir } from 'node:fs/promises';

import { beforeEach, describe, expect, it, vi } from 'vitest';

import type { ProcessContext } from '../../types/index.js';

const mockExeca = vi.fn();
vi.mock('execa', () => ({ execa: mockExeca }));

vi.mock('ffmpeg-static', () => ({ default: '/usr/bin/ffmpeg' }));
vi.mock('@ffprobe-installer/ffprobe', () => ({ path: '/usr/bin/ffprobe' }));

const mockFileExists = vi.fn();
vi.mock('../../core/utils/filesystem/paths.js', () => ({
  fileExists: mockFileExists,
  ensureDir: vi.fn(),
}));

vi.mock('../../logging/logger.js', () => ({
  logger: { debug: vi.fn(), info: vi.fn(), error: vi.fn(), success: vi.fn() },
}));

vi.mock('node:fs/promises', () => ({ readdir: vi.fn() }));

const VIDEO_METADATA = JSON.stringify({
  format: { format_name: 'mov,mp4', duration: '4' },
  streams: [{ codec_type: 'video' }],
});

/**
 * Stand in for execa 9.6.1: an uncancelled run completes, and an aborted `cancelSignal`
 * rejects with an `ExecaError`-shaped error whose `cause` is the abort reason.
 */
function simulateExeca(
  _file: string,
  _args: string[],
  options?: { cancelSignal?: AbortSignal },
): Promise<{ stdout: string }> {
  const cancelSignal = options?.cancelSignal;
  if (!cancelSignal) return Promise.resolve({ stdout: '' });
  return new Promise((_resolve, reject) => {
    cancelSignal.addEventListener('abort', () => {
      const error = Object.assign(new Error('Command was canceled'), {
        isCanceled: true,
        cause: cancelSignal.reason,
      });
      reject(error);
    });
  });
}

function makeCtx(): ProcessContext {
  return {
    options: {
      mode: 'file',
      inputPath: '/tmp/test.mp4',
      count: 5,
      threshold: 0.5,
      pruneMode: 'threshold-with-cap',
      sheet: null,
      includeEdges: false,
      outputPath: '/out',
      fps: 5,
      maxFrames: 300,
      scale: 720,
      quality: 80,
      iouThreshold: 0.9,
      animationThreshold: 5,
      debug: false,
      maxSegmentDuration: 300,
      concurrency: 2,
    },
    workspacePath: '/tmp/workspace',
    frames: [],
    graph: [],
    status: 'EXTRACTING',
    emitProgress: vi.fn(),
  };
}

describe('media tool cancellation', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockFileExists.mockResolvedValue(true);
    vi.mocked(readdir).mockResolvedValue([]);
  });

  it('passes cancelSignal and a 2000 ms force-kill bound to every tool call', async () => {
    const { extractFrames, extractFramesForRange } = await import(
      '../../core/extractor/extractor.js'
    );
    mockExeca.mockImplementation(async (file: string) => ({
      stdout: file === '/usr/bin/ffprobe' ? VIDEO_METADATA : '',
    }));
    const { signal } = new AbortController();
    const toolOptions = { cancelSignal: signal, forceKillAfterDelay: 2000 };

    await extractFrames(makeCtx(), signal);
    await extractFramesForRange('/tmp/test.mp4', '/tmp/range', 5, 720, 0, 1, 5, signal);

    expect(mockExeca).toHaveBeenCalledTimes(3);
    for (const call of mockExeca.mock.calls) {
      expect(call[2]).toEqual(toolOptions);
    }
  });

  it('keeps the two-argument tool call when no signal is given', async () => {
    const { getVideoMetadata } = await import('../../core/extractor/extractor.js');
    mockExeca.mockResolvedValue({ stdout: VIDEO_METADATA });

    await getVideoMetadata('/tmp/test.mp4');

    expect(mockExeca.mock.calls[0]).toHaveLength(2);
  });

  it('rejects with the default AbortError instead of the execa cancellation error', async () => {
    const { extractFramesForRange } = await import('../../core/extractor/extractor.js');
    mockExeca.mockImplementation(simulateExeca);
    const controller = new AbortController();

    const run = extractFramesForRange('/tmp/test.mp4', '/tmp/range', 5, 720, 0, 1, 5, controller.signal);
    controller.abort();

    await expect(run).rejects.toBe(controller.signal.reason);
    await expect(run).rejects.toBeInstanceOf(DOMException);
    await expect(run).rejects.toMatchObject({ name: 'AbortError' });
  });

  it('passes a caller-supplied reason through unchanged', async () => {
    const { getVideoMetadata } = await import('../../core/extractor/extractor.js');
    mockExeca.mockImplementation(simulateExeca);
    const controller = new AbortController();
    const reason = { code: 'CALLER_STOP' };

    const run = getVideoMetadata('/tmp/test.mp4', controller.signal);
    controller.abort(reason);

    await expect(run).rejects.toBe(reason);
  });

  it('rethrows a tool failure unchanged while the signal is not aborted', async () => {
    const { getVideoMetadata } = await import('../../core/extractor/extractor.js');
    const failure = new Error('ffprobe failed');
    mockExeca.mockRejectedValue(failure);

    await expect(
      getVideoMetadata('/tmp/test.mp4', new AbortController().signal),
    ).rejects.toBe(failure);
  });

  it('never spawns a tool for an already aborted signal', async () => {
    const { getVideoMetadata } = await import('../../core/extractor/extractor.js');
    mockExeca.mockImplementation(simulateExeca);
    const controller = new AbortController();
    controller.abort();

    await expect(
      getVideoMetadata('/tmp/test.mp4', controller.signal),
    ).rejects.toBe(controller.signal.reason);
    expect(mockExeca).not.toHaveBeenCalled();
  });

  it('extractFrames does not turn a cancelled ffprobe into a metadata error', async () => {
    const { extractFrames } = await import('../../core/extractor/extractor.js');
    mockExeca.mockImplementation(simulateExeca);
    const controller = new AbortController();

    const run = extractFrames(makeCtx(), controller.signal);
    await vi.waitFor(() => expect(mockExeca).toHaveBeenCalledTimes(1));
    controller.abort();

    await expect(run).rejects.toBe(controller.signal.reason);
    expect(mockExeca).toHaveBeenCalledTimes(1);
    expect(mockExeca.mock.calls[0][0]).toBe('/usr/bin/ffprobe');
  });
});
