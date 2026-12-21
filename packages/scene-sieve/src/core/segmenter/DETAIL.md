# SPEC: segmenter

## Requirements

frames 입력과 file 모드의 GIF를 제외한 입력을 받아, 원본 길이와 `maxSegmentDuration`에 따라 전역 FPS 격자에 정렬된 계획을 만들고 `concurrency`만큼 병렬 처리한다. 단일 파이프라인과 같은 형태의 `SieveResult`를 돌려준다. 세그먼트 경계에서 프레임이 중복되거나 유실되지 않아야 하며 edge·animation ID는 전역 ID로 다시 매핑되어야 한다.

## API Contracts

### `shouldSegment(resolvedOptions: ResolvedOptions, options: SieveOptions): boolean`

- frames 모드와 file 모드의 `.gif` 확장자(대소문자 무관) 입력은 거짓이고 나머지는 참이다. 입력 길이는 검사하지 않는 진입 predicate이므로 짧은 MP4와 buffer 모드 GIF도 세그먼트 경로로 진입한다.

### `computeSegmentPlan(...)` — 세그먼트 계획

- 원본 길이가 `maxSegmentDuration` 이하이면 overlap 없는 계획 하나를 반환한다. 더 길면 해당 길이의 논리 구간으로 나누고 격자와 예산에 따라 실제 계획 수를 결정한다.
- 논리 구간 `[startTime, endTime)`마다 전역 격자점 `k / effectiveFps`를 소유한다. 격자점이 없는 구간은 제외하며 반환 인덱스는 제외 후 연속이다.
- 내부 경계 양쪽에 이웃 격자점 한 개씩을 overlap으로 포함한다(`overlapBefore`·`overlapAfter`는 0 또는 1). `allocatedFrames`는 overlap을 포함한 `-frames:v` 값이고, overlap을 뺀 합은 전체 예산 이하다. 단일 세그먼트의 상한은 전체 `maxFrames`다.
- `extractStartTime`은 첫 추출 격자점(`(firstSlot - overlapBefore) / effectiveFps`)이다. 추출 종료는 마지막 슬롯을 출력할 수 있도록 한 격자 간격까지 확장하되 원본 길이를 넘지 않는다. 마지막 세그먼트는 원본 끝까지 추출한다.
- 예산이 격자점보다 적으면 앞 세그먼트부터 슬롯을 채우고, 슬롯이 0인 세그먼트는 만들지 않는다.

### `processSegment(inputPath, segment, workspacePath, resolvedOptions, onProgress, signal?)`: Promise<SegmentResult>

- 세그먼트 전용 workspace(`createSegmentWorkspace`)에서 `extractFramesForRange(…, extractStartTime, …, allocatedFrames, signal)`로 추출하고 `analyzeFrames(ctx, signal)`·가지치기를 수행한다. 추출과 분석 사이에서 `signal?.throwIfAborted()`를 확인한다.
- 세그먼트 분석 컨텍스트에는 해당 세그먼트의 `effectiveFps`를 둔다. 결과에 `analysisResolution`(분석 좌표계 크기)을 포함한다. 분석하지 않은 0·1프레임 세그먼트는 0×0이다.
- 세그먼트마다 animation tracker가 새로 시작한다.

### `mergeSegmentFrames(segmentResults: SegmentResult[])`

- 로컬 timestamp에 `extractStartTime`을 한 번만 더해 전역 timestamp를 만든다.
- 같은 전역 슬롯의 중복 프레임은 앞 세그먼트 프레임을 유지한다. 중복 프레임의 `(segmentIndex, localId)`는 생존 프레임의 globalId로 별칭된다.
- edge: 별칭 후 `source === target`이면 버리고, 같은 `(source, target)` 쌍은 높은 점수 간선의 change를 포함한 나머지 필드를 보존한다. ID만 전역 ID로 바꾼다.
- animation: 별칭 후 `startFrameId === endFrameId`이면 버리고, 같은 `(startFrameId, endFrameId)` 쌍은 먼저 온 항목 하나만 남긴다. `durationMs`는 세그먼트 tracker 값을 유지한다. 경계를 가로지르는 반복 영역은 두 animation으로 나뉠 수 있다(알려진 한계).
- `analysisResolution`은 첫 세그먼트의 값을 그대로 전달한다. 빈 병합은 0×0이다.

### `runSegmentedPipeline(options: SieveOptions, resolvedOptions: ResolvedOptions): Promise<SieveResult>`

- `computeSegmentPlan`으로 계획을 만들고 `scheduling/run-cancellable-tasks.ts`의 `runCancellableTasks(tasks, resolvedOptions.concurrency, options.signal)`로 세그먼트를 병렬 실행한다. 각 작업은 받은 작업 신호로 `createSegmentWorkspace`와 `processSegment`를 실행한다.
- `ANALYZING` 진행률은 세그먼트 분석 진행률의 가중합이다. 세그먼트의 가중치는 그 `duration`을 계획된 모든 세그먼트 `duration`의 합으로 나눈 값이다. 격자점이 없어 계획에서 빠진 구간은 분모에 들어가지 않으므로, 모든 세그먼트가 100이면 가중합도 100이다.
- 중단 확인 지점: 호출 시작(이미 abort된 신호는 workspace 없이 reject), workspace 생성 뒤, 입력 해석 뒤, 각 세그먼트 시작 전, 가지치기 전, finalize 전. 메타데이터는 `getVideoMetadata(inputPath, signal)`로 취소 가능하게 읽고, `finalizeSelection(ctx, selected, signal)`에 신호를 넘긴다.
- `catch`는 먼저 `options.signal?.throwIfAborted()`를 실행해 중단을 감싸지 않은 `signal.reason`으로 reject한다.
- 병합 결과에 최종 가지치기를 적용하고, 최종 출력 컨텍스트에는 전역 `effectiveFps`와 원본 `sourceDurationSec`을 둔다. Finalize는 일반 경로와 같은 `finalizeSelection`(core의 output organ)에 위임한다. 반환 video·frames·sheet는 문서와 같고 API animations는 0-based를 유지한다. sheetBuffer는 buffer/frames 모드에만 있으며 시트가 없으면 두 시트 키를 모두 생략한다.
- 세그먼트 workspace 정리는 orchestrator와 같은 debug 규칙을 따른다. 정리는 시작한 세그먼트가 모두 정착한 뒤에만 일어나므로, 정리 중이나 정리 뒤에 도는 도구나 다시 만들어지는 세그먼트 디렉터리는 없다.

### `runCancellableTasks<T>(tasks, limit, signal?)`: Promise<T[]> (`scheduling/` organ)

- `tasks`는 `(signal: AbortSignal) => Promise<T>` 목록이다. 기존 `concurrencyLimit(limit)` 아래에서 최대 `limit`개를 동시에 실행한다.
- 작업 신호는 호출자 `signal`과 내부 중지 신호를 `AbortSignal.any`로 묶은 것이다(호출자 신호가 없으면 내부 중지 신호). 각 작업은 시작 직전에 작업 신호를 확인하므로 abort나 실패 뒤에는 대기 중인 작업이 시작하지 않는다.
- 작업 하나가 reject하면 그 오류를 reason으로 내부 중지 신호를 abort한다. 실행 중인 형제는 작업 신호로 도구를 멈춘다.
- 모든 작업이 정착한 뒤에만 정착한다. 호출자 신호가 abort되었으면 `signal.reason`, 아니면 첫 실패(시간순)로 reject하고, 그 외에는 입력 순서의 결과를 반환한다.

## Acceptance Criteria

### plan-grid — 격자 정렬 계획

- 모든 세그먼트의 소유 슬롯 수는 양수이고, overlap을 제외한 `allocatedFrames` 합은 `maxFrames` 이하다.
- 첫 세그먼트의 `overlapBefore`와 마지막 세그먼트의 `overlapAfter`는 0이다.
- 격자점이 없는 구간은 계획에 나타나지 않고 인덱스는 0부터 연속이다.

### merge-alias — 병합과 별칭

- 병합 결과의 timestamp는 전역 격자 `k / effectiveFps`와 일치하며 같은 슬롯의 프레임은 하나만 남는다.
- 별칭 후 자기 참조 edge·animation은 없고, 같은 쌍의 edge는 하나(높은 점수)만 남는다.
- 경계 양쪽 프레임을 잇는 edge는 dedup 뒤에도 유지된다.

### segment-abort — 분할 경로의 중단

- 세그먼트 도구 실행 중 abort하면 시작한 세그먼트의 도구가 모두 종료된 뒤 `signal.reason`으로 reject하고 workspace가 남지 않는다.
- abort 뒤에는 아직 시작하지 않은 세그먼트가 시작하지 않는다.
- 세그먼트 하나가 실패하면 형제가 멈추고, 모두 정착한 뒤 같은 첫 오류로 reject한다.

### segment-progress — 분할 경로의 진행률

- 모든 세그먼트가 분석 진행률 100을 보고하면 가중 `ANALYZING` 진행률은 100이다.
- 격자점이 없는 구간이 계획에서 빠진 입력도 같다. 예: `maxSegmentDuration` 300초에서 300.033초, 301초, 601초 입력.

### segment-context — FPS·해상도 전달

- 세그먼트 컨텍스트의 `effectiveFps`는 해당 세그먼트 값, 최종 컨텍스트는 전역 값이다.
- `mergeSegmentFrames`는 첫 세그먼트의 `analysisResolution`을 전달하고 빈 병합은 0×0이다.

## Last Updated

이 문서는 Requirements, API Contracts, Acceptance Criteria 가운데 하나가 바뀔 때, 그 코드를 바꾸기 전에 갱신한다.
