import { beforeEach, describe, expect, it, vi } from 'vitest';

import type {
  FrameNode,
  ProcessContext,
  ResolvedOptions,
  SieveOptions,
} from '../../types/index.js';

const mockGetVideoMetadata = vi.fn();
const mockExtractFramesForRange = vi.fn();
const mockAnalyzeFrames = vi.fn();
const mockFinalizeSelection = vi.fn();

vi.mock('../../core/extractor/extractor.js', () => ({
  getVideoMetadata: mockGetVideoMetadata,
  extractFramesForRange: mockExtractFramesForRange,
}));

vi.mock('../../core/analyzer/analyzer.js', () => ({
  analyzeFrames: mockAnalyzeFrames,
}));

vi.mock('../../core/utils/output/finalize-selection.js', () => ({
  finalizeSelection: mockFinalizeSelection,
}));

vi.mock('../../core/input-resolver/input-resolver.js', () => ({
  resolveInput: vi.fn(async () => ({
    frames: [],
    resolvedInputPath: undefined,
  })),
}));

vi.mock('../../core/workspace/workspace.js', () => ({
  createWorkspace: vi.fn(async () => '/ws'),
  createSegmentWorkspace: vi.fn(
    async (_parent: string, index: number) => `/ws/segments/${index}`,
  ),
  cleanupWorkspace: vi.fn(async () => undefined),
}));

vi.mock('../../logging/logger.js', () => ({
  logger: {
    debug: vi.fn(),
    info: vi.fn(),
    warn: vi.fn(),
    error: vi.fn(),
    success: vi.fn(),
  },
  setDebugMode: vi.fn(),
}));

/** Default file-mode settings: 300 candidates, 300 s segments, two segments in parallel. */
const resolvedOptions: ResolvedOptions = {
  mode: 'file',
  inputPath: '/input.mp4',
  count: 20,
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
};

/**
 * Build fake extracted candidates on a segment's local grid.
 * @param count - Number of candidates, the segment's `-frames:v` limit.
 * @param fps - Positive segment sampling frequency.
 * @returns Candidates with zero-based IDs and local timestamps.
 */
function fakeFrames(count: number, fps: number): FrameNode[] {
  return Array.from({ length: count }, (_, id) => ({
    id,
    timestamp: id / fps,
    extractPath: `/ws/frame_${id}.jpg`,
  }));
}

/**
 * Run the segmented pipeline on a fake input whose segments each report 100% analysis.
 * @param totalDuration - Positive container duration in seconds, as ffprobe reports it.
 * @returns The weighted ANALYZING percentages, without the explicit 100 sent after all segments.
 */
async function weightedAnalyzingProgress(
  totalDuration: number,
): Promise<number[]> {
  mockGetVideoMetadata.mockResolvedValue({
    format: { duration: String(totalDuration) },
  });
  mockExtractFramesForRange.mockImplementation(
    async (
      _inputPath: string,
      _outputDir: string,
      fps: number,
      _scale: number,
      _startTime: number,
      _duration: number,
      frameLimit: number,
    ) => fakeFrames(frameLimit, fps),
  );
  mockAnalyzeFrames.mockImplementation(async (ctx: ProcessContext) => {
    ctx.emitProgress(100);
    return {
      edges: [],
      animations: [],
      analysisResolution: { width: 720, height: 405 },
    };
  });
  mockFinalizeSelection.mockResolvedValue({
    outputFiles: [],
    animations: [],
    document: { video: undefined, frames: [] },
  });

  const { runSegmentedPipeline } =
    await import('../../core/segmenter/segmenter.js');
  const events: Array<[string, number]> = [];
  const options: SieveOptions = {
    mode: 'file',
    inputPath: '/input.mp4',
    onProgress: (phase, percent) => events.push([phase, percent]),
  };
  await runSegmentedPipeline(options, resolvedOptions);

  const analyzing = events
    .filter(([phase]) => phase === 'ANALYZING')
    .map(([, percent]) => percent);
  return analyzing.slice(0, -1);
}

describe('runSegmentedPipeline ANALYZING progress', () => {
  beforeEach(() => vi.clearAllMocks());

  it.each([299, 300, 300 + 1 / 30, 301, 600, 601])(
    '%s s input: segment weights alone bring progress to 100',
    async (totalDuration) => {
      const weighted = await weightedAnalyzingProgress(totalDuration);
      expect(Math.max(...weighted)).toBeCloseTo(100, 9);
    },
  );
});
