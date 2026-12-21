import { beforeEach, describe, expect, it, vi } from 'vitest';

import type { ProcessContext, SieveOptions } from '../../types/index.js';

const mockAnalyzeFrames = vi.fn();
const mockExtractFrames = vi.fn();
const mockResolveOptions = vi.fn();
const mockResolveInput = vi.fn();
const mockCreateWorkspace = vi.fn();
const mockCleanupWorkspace = vi.fn();
const mockFinalizeOutput = vi.fn();
const mockReadFramesAsBuffers = vi.fn();
const mockPruneByThresholdWithCap = vi.fn();
const mockSetDebugMode = vi.fn();
const mockShouldSegment = vi.fn();
const mockRunSegmentedPipeline = vi.fn();
const mockRenderContactSheet = vi.fn();
const mockSharpMetadata = vi.fn(async () => ({ width: 101, height: 67 }));

vi.mock('../../core/utils/sheet/render-contact-sheet.js', () => ({ renderContactSheet: mockRenderContactSheet }));

vi.mock('sharp', () => ({
  default: vi.fn(() => ({
    metadata: mockSharpMetadata,
  })),
}));

vi.mock('../../core/analyzer/analyzer.js', () => ({
  analyzeFrames: mockAnalyzeFrames,
}));

vi.mock('../../core/extractor/extractor.js', () => ({
  extractFrames: mockExtractFrames,
}));

vi.mock('../../core/segmenter/segmenter.js', () => ({
  shouldSegment: mockShouldSegment,
  runSegmentedPipeline: mockRunSegmentedPipeline,
}));

vi.mock('../../core/input-resolver/input-resolver.js', () => ({
  resolveOptions: mockResolveOptions,
  resolveInput: mockResolveInput,
}));

vi.mock('../../core/workspace/workspace.js', () => ({
  createWorkspace: mockCreateWorkspace,
  cleanupWorkspace: mockCleanupWorkspace,
  finalizeOutput: mockFinalizeOutput,
  readFramesAsBuffers: mockReadFramesAsBuffers,
}));

vi.mock('../../core/pruner/pruner.js', () => ({
  pruneByThresholdWithCap: mockPruneByThresholdWithCap,
}));

vi.mock('../../logging/logger.js', () => ({
  logger: { debug: vi.fn(), info: vi.fn(), error: vi.fn(), success: vi.fn() },
  setDebugMode: mockSetDebugMode,
  setJsonMode: vi.fn(),
}));

const defaultResolvedOptions = {
  mode: 'file' as const,
  inputPath: '/input.mp4',
  count: 20,
  threshold: 0.5,
  pruneMode: 'threshold-with-cap' as const,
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
};

const mockFrames = [
  { id: 0, timestamp: 0, extractPath: '/tmp/ws/frames/frame_000001.jpg' },
  { id: 1, timestamp: 1, extractPath: '/tmp/ws/frames/frame_000002.jpg' },
  { id: 2, timestamp: 2, extractPath: '/tmp/ws/frames/frame_000003.jpg' },
];

const mockEdges = [
  { sourceId: 0, targetId: 1, score: 0.5 },
  { sourceId: 1, targetId: 2, score: 0.8 },
];

function setupDefaultMocks(modeOverride?: 'file' | 'buffer' | 'frames') {
  const mode = modeOverride ?? 'file';
  mockShouldSegment.mockReturnValue(false);
  mockResolveOptions.mockReturnValue({ ...defaultResolvedOptions, mode });
  mockCreateWorkspace.mockResolvedValue('/tmp/ws');
  mockResolveInput.mockResolvedValue({
    frames: mode === 'frames' ? mockFrames : [],
    resolvedInputPath: '/input.mp4',
  });
  mockExtractFrames.mockImplementation(async (ctx: ProcessContext) => {
    ctx.effectiveFps = 0.2;
    ctx.sourceDurationSec = 10;
    return mockFrames;
  });
  mockAnalyzeFrames.mockResolvedValue({
    edges: mockEdges,
    animations: [],
    analysisResolution: { width: 50, height: 33 },
  });
  mockPruneByThresholdWithCap.mockReturnValue(new Set([0, 1, 2]));
  mockFinalizeOutput.mockResolvedValue([
    '/out/scene_001.jpg',
    '/out/scene_002.jpg',
    '/out/scene_003.jpg',
  ]);
  mockReadFramesAsBuffers.mockResolvedValue([
    Buffer.from('frame1'),
    Buffer.from('frame2'),
    Buffer.from('frame3'),
  ]);
  mockCleanupWorkspace.mockResolvedValue(undefined);
}

describe('runPipeline', () => {
  it('passes one v2 document to file output and shares its frame array with the API', async () => {
    setupDefaultMocks();
    const { runPipeline } = await import('../../core/orchestrator/orchestrator.js');
    const result = await runPipeline({ mode: 'file', inputPath: '/input.mp4' });
    const document = mockFinalizeOutput.mock.calls[0][2];
    expect(document).toMatchObject({ metadataVersion: 2 });
    expect(result.frames).toBe(document.frames);
    expect(result.frames).toHaveLength(3);
    expect('sheet' in result).toBe(false);
    expect('sheetBuffer' in result).toBe(false);
  });

  it('returns a separate contact sheet buffer in buffer mode', async () => {
    setupDefaultMocks('buffer');
    const sheet = { columns: 4, tileWidth: 320, maxTiles: 40, label: true };
    mockResolveOptions.mockReturnValue({ ...defaultResolvedOptions, mode: 'buffer', sheet });
    const buffer = Buffer.from([0xff, 0xd8, 0xff, 0xd9]);
    const metadata = { fileName: 'sheet.jpg', columns: 3, tileWidth: 320, tileHeight: 212, frameIds: [1, 2, 3], sampled: false };
    mockRenderContactSheet.mockResolvedValue({ buffer, metadata });
    const { runPipeline } = await import('../../core/orchestrator/orchestrator.js');
    const result = await runPipeline({ mode: 'buffer', inputBuffer: Buffer.from('video'), sheet: true });
    expect(result.sheetBuffer).toBe(buffer);
    expect(result.sheet).toBe(metadata);
    expect(result.frames).toHaveLength(result.outputBuffers!.length);
    expect(mockRenderContactSheet).toHaveBeenCalledWith({ selected: mockFrames, resolution: { width: 101, height: 67 }, options: sheet, quality: 80 });
  });
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('resets debug mode on every call, including omitted and explicit false', async () => {
    setupDefaultMocks('file');
    const { runPipeline } = await import('../../core/orchestrator/orchestrator.js');
    await runPipeline({ mode: 'file', inputPath: '/input.mp4', debug: true });
    await runPipeline({ mode: 'file', inputPath: '/input.mp4' });
    await runPipeline({ mode: 'file', inputPath: '/input.mp4', debug: false });
    expect(mockSetDebugMode.mock.calls).toEqual([[true], [false], [false]]);
  });

  it('file 모드: extractFrames가 호출된다', async () => {
    setupDefaultMocks('file');
    mockExtractFrames.mockImplementationOnce(async (ctx: ProcessContext) => {
      ctx.effectiveFps = 0.2;
      ctx.sourceDurationSec = 10;
      return mockFrames;
    });
    const { runPipeline } = await import('../../core/orchestrator/orchestrator.js');

    const options: SieveOptions = { mode: 'file', inputPath: '/input.mp4' };
    const result = await runPipeline(options);
    expect(result.video).toEqual({
      originalDurationMs: 10000,
      fps: 0.2,
      resolution: { width: 101, height: 67 },
      candidatesCount: 3,
      selectedCount: 3,
      source: { fileName: 'input.mp4', mode: 'file' },
    });

    expect(mockExtractFrames).toHaveBeenCalledTimes(1);
    expect(mockAnalyzeFrames.mock.calls[0][0]).toMatchObject({
      effectiveFps: 0.2,
      sourceDurationSec: 10,
    });
  });

  it('buffer 모드: readFramesAsBuffers가 호출되고 outputBuffers를 반환한다', async () => {
    setupDefaultMocks('buffer');
    mockResolveOptions.mockReturnValue({
      ...defaultResolvedOptions,
      mode: 'buffer',
    });
    const { runPipeline } = await import('../../core/orchestrator/orchestrator.js');

    const options: SieveOptions = {
      mode: 'buffer',
      inputBuffer: Buffer.from('video-data'),
    };
    const result = await runPipeline(options);

    expect(mockReadFramesAsBuffers).toHaveBeenCalledTimes(1);
    expect(result.outputBuffers).toBeDefined();
    expect(Array.isArray(result.outputBuffers)).toBe(true);
    expect(result.video).toMatchObject({ originalDurationMs: 10000, fps: 0.2 });
  });

  it('frames 모드: extractFrames가 호출되지 않는다', async () => {
    setupDefaultMocks('frames');
    mockResolveOptions.mockReturnValue({
      ...defaultResolvedOptions,
      mode: 'frames',
    });
    const { runPipeline } = await import('../../core/orchestrator/orchestrator.js');

    const options: SieveOptions = {
      mode: 'frames',
      inputFrames: [Buffer.from('frame1'), Buffer.from('frame2')],
    };
    const result = await runPipeline(options);
    expect(result.video).toMatchObject({ originalDurationMs: 2000, fps: 1 });
    expect(mockAnalyzeFrames.mock.calls[0][0].analysisResolution).toEqual({
      width: 50,
      height: 33,
    });

    expect(mockExtractFrames).not.toHaveBeenCalled();
    expect(mockAnalyzeFrames.mock.calls[0][0]).toMatchObject({
      effectiveFps: 1,
      frames: mockFrames,
    });
  });

  it('에러 발생 시 cleanupWorkspace가 호출된다', async () => {
    setupDefaultMocks('file');
    mockExtractFrames.mockRejectedValue(new Error('FFmpeg 오류'));
    const { runPipeline } = await import('../../core/orchestrator/orchestrator.js');

    const options: SieveOptions = { mode: 'file', inputPath: '/input.mp4' };
    await expect(runPipeline(options)).rejects.toThrow('FFmpeg 오류');

    expect(mockCleanupWorkspace).toHaveBeenCalledTimes(1);
  });

  it('debug=true 시 cleanupWorkspace가 호출되지 않는다', async () => {
    setupDefaultMocks('file');
    mockResolveOptions.mockReturnValue({
      ...defaultResolvedOptions,
      debug: true,
    });
    const { runPipeline } = await import('../../core/orchestrator/orchestrator.js');

    const options: SieveOptions = {
      mode: 'file',
      inputPath: '/input.mp4',
      debug: true,
    };
    await runPipeline(options);

    expect(mockCleanupWorkspace).not.toHaveBeenCalled();
  });

  it('SieveResult 구조를 올바르게 반환한다', async () => {
    setupDefaultMocks('file');
    const { runPipeline } = await import('../../core/orchestrator/orchestrator.js');

    const options: SieveOptions = { mode: 'file', inputPath: '/input.mp4' };
    const result = await runPipeline(options);

    expect(result).toMatchObject({
      success: true,
      outputFiles: expect.any(Array),
      executionTimeMs: expect.any(Number),
    });
    expect(typeof result.originalFramesCount).toBe('number');
    expect(typeof result.prunedFramesCount).toBe('number');
    expect(result.executionTimeMs).toBeGreaterThanOrEqual(0);
  });

  it('기본 동작: pruneByThresholdWithCap이 호출된다', async () => {
    setupDefaultMocks('file');
    const { runPipeline } = await import('../../core/orchestrator/orchestrator.js');

    const options: SieveOptions = { mode: 'file', inputPath: '/input.mp4' };
    await runPipeline(options);

    expect(mockPruneByThresholdWithCap).toHaveBeenCalledTimes(1);
  });

  it('shouldSegment=true 시 runSegmentedPipeline에 위임한다', async () => {
    setupDefaultMocks('file');
    mockShouldSegment.mockReturnValue(true);
    const mockResult = {
      success: true,
      originalFramesCount: 100,
      prunedFramesCount: 10,
      outputFiles: ['/out/frame_0001.jpg'],
      executionTimeMs: 500,
    };
    mockRunSegmentedPipeline.mockResolvedValue(mockResult);

    const { runPipeline } = await import('../../core/orchestrator/orchestrator.js');
    const options: SieveOptions = { mode: 'file', inputPath: '/input.mp4' };
    const result = await runPipeline(options);

    expect(mockRunSegmentedPipeline).toHaveBeenCalledTimes(1);
    expect(mockExtractFrames).not.toHaveBeenCalled();
    expect(result).toBe(mockResult);
  });
});

describe('runPipeline abort', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    setupDefaultMocks('file');
  });

  it('rejects an already aborted signal before creating a workspace or delegating', async () => {
    mockShouldSegment.mockReturnValue(true);
    const controller = new AbortController();
    controller.abort();
    const { runPipeline } = await import('../../core/orchestrator/orchestrator.js');

    const run = runPipeline({ mode: 'file', inputPath: '/input.mp4', signal: controller.signal });

    await expect(run).rejects.toBe(controller.signal.reason);
    await expect(run).rejects.toMatchObject({ name: 'AbortError' });
    expect(mockCreateWorkspace).not.toHaveBeenCalled();
    expect(mockRunSegmentedPipeline).not.toHaveBeenCalled();
    expect(mockExtractFrames).not.toHaveBeenCalled();
  });

  it('forwards the signal to the extraction and analysis stages', async () => {
    const { signal } = new AbortController();
    const { runPipeline } = await import('../../core/orchestrator/orchestrator.js');

    await runPipeline({ mode: 'file', inputPath: '/input.mp4', signal });

    expect(mockExtractFrames.mock.calls[0][1]).toBe(signal);
    expect(mockAnalyzeFrames.mock.calls[0][1]).toBe(signal);
  });

  it('stops at the next checkpoint when aborted during extraction and still cleans up', async () => {
    const controller = new AbortController();
    mockExtractFrames.mockImplementation(async () => {
      controller.abort();
      return mockFrames;
    });
    const { runPipeline } = await import('../../core/orchestrator/orchestrator.js');

    const rejection = await runPipeline({ mode: 'file', inputPath: '/input.mp4', signal: controller.signal })
      .catch((error: unknown) => error);

    expect(rejection).toBe(controller.signal.reason);
    expect(rejection).toMatchObject({ name: 'AbortError' });
    expect(mockAnalyzeFrames).not.toHaveBeenCalled();
    expect(mockCleanupWorkspace).toHaveBeenCalledWith('/tmp/ws');
  });

  it('rejects with a non-Error caller reason unchanged', async () => {
    const controller = new AbortController();
    const reason = { code: 'CALLER_STOP' };
    mockAnalyzeFrames.mockImplementation(async (_ctx: ProcessContext, signal?: AbortSignal) => {
      controller.abort(reason);
      signal?.throwIfAborted();
      return { edges: mockEdges, animations: [], analysisResolution: { width: 50, height: 33 } };
    });
    const { runPipeline } = await import('../../core/orchestrator/orchestrator.js');

    await expect(
      runPipeline({ mode: 'file', inputPath: '/input.mp4', signal: controller.signal }),
    ).rejects.toBe(reason);
  });

  it('does not write output when aborted while the contact sheet renders', async () => {
    const sheet = { columns: 4, tileWidth: 320, maxTiles: 40, label: true };
    mockResolveOptions.mockReturnValue({ ...defaultResolvedOptions, sheet });
    const controller = new AbortController();
    mockRenderContactSheet.mockImplementation(async () => {
      controller.abort();
      return {
        buffer: Buffer.from([0xff, 0xd8, 0xff, 0xd9]),
        metadata: { fileName: 'sheet.jpg', columns: 3, tileWidth: 320, tileHeight: 212, frameIds: [1, 2, 3], sampled: false },
      };
    });
    const { runPipeline } = await import('../../core/orchestrator/orchestrator.js');

    const rejection = await runPipeline({ mode: 'file', inputPath: '/input.mp4', sheet: true, signal: controller.signal })
      .catch((error: unknown) => error);

    expect(rejection).toBe(controller.signal.reason);
    expect(mockRenderContactSheet).toHaveBeenCalledTimes(1);
    expect(mockFinalizeOutput).not.toHaveBeenCalled();
  });

  it('does not render the contact sheet when aborted while output dimensions are read', async () => {
    const sheet = { columns: 4, tileWidth: 320, maxTiles: 40, label: true };
    mockResolveOptions.mockReturnValue({ ...defaultResolvedOptions, sheet });
    const controller = new AbortController();
    mockSharpMetadata.mockImplementationOnce(async () => {
      controller.abort();
      return { width: 101, height: 67 };
    });
    const { runPipeline } = await import('../../core/orchestrator/orchestrator.js');

    const rejection = await runPipeline({ mode: 'file', inputPath: '/input.mp4', sheet: true, signal: controller.signal })
      .catch((error: unknown) => error);

    expect(rejection).toBe(controller.signal.reason);
    expect(mockRenderContactSheet).not.toHaveBeenCalled();
    expect(mockFinalizeOutput).not.toHaveBeenCalled();
  });
});
