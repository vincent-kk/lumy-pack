# Core 파이프라인 명세

## Requirements

- 플랫폼 감지 → (인증 확인 ∥ blame 실행) → 조상 추적 → PR 조회 단계를 오케스트레이션
- 인증 확인과 blame을 `Promise.allSettled`로 병렬 실행하여 지연 시간 최소화
- git 헬스 및 플랫폼 가용성으로 운영 수준 결정
- 스쿼시 머지 감지를 위한 AST diff 기반 딥 트레이싱 지원
- 결과를 노드, 경고, 수준이 포함된 `TraceFullResult`로 집계
- PR 조회 순서: 캐시(이름공간 `pr-v2`) → 플랫폼 API로 blame 커밋 c 조회(Level 2) → 로컬 판정(L3g) → patch-id 일치(사슬이 비었거나 `deep`)
- 로컬 판정(L3g)은 커밋 사실(`%P`, `%s`, `%cn`, `%ce`)을 한 번 읽고 다음 순서로 번호를 받는다
  1. L1 확정: 제목이 `(#N)`으로 끝나고 커미터가 `GitHub <noreply@github.com>`
  2. L1m: 제목이 `Merge pull request #N from `. c가 기준의 첫 부모 사슬 밖이면 소유자 확인
  3. L2r-o: c가 사슬 밖이면 사슬에서 c를 들여온 병합부터 c 쪽 부모로 내려가 가장 안쪽 번호. 가장 바깥이 아닌 `from <owner>/` 병합은 소유자 확인
  4. 미확인 대체: 커미터가 GitHub이 아닌 `(#N)` → 거부된 c 자신의 L1m → 가장 안쪽 거부 번호
- 기준 참조: c가 `refs/remotes/<remote>/HEAD`의 조상이면 그 참조, 아니면 `HEAD`
- 소유자 확인은 원격 소유자를 알 때만 하고 소문자로 비교한다
- 플랫폼 어댑터가 있으면 소유자 확인이 거부할 병합을 `getPRForCommit`으로 한 번 더 확인하고, 병합된 PR을 받으면 거부하지 않고 `exact`로 받는다. fork에서 연 PR의 병합 제목에는 fork 소유자가 적히기 때문이다
- 사슬 병합에 대한 API 호출은 조회 한 번에 10회까지다

## API Contracts

- `trace(options: TraceOptions): Promise<TraceFullResult>` — 전체 파이프라인 실행
- `health(): Promise<HealthReport>` — Git 버전, 플랫폼 인증, AST 가용성
- `clearCache(): Promise<void>` — 모든 FileCache 인스턴스 초기화
- `graph(options: GraphOptions): Promise<GraphResult>` — `options.cwd`에서 플랫폼을 판별하고 인증한 뒤 `traverseIssueGraph`에 위임하여 PR/이슈 관계 그래프 반환
- PR 노드의 `confidence`:

| 답 | `confidence` |
|---|---|
| API 답, API가 `mergedAt`으로 확인한 사슬 병합, 또는 API가 확인한 소유자 불일치 병합 | `exact` |
| L1 확정, 사슬 위 L1m | `exact` |
| 사슬 밖에서 소유자 확인을 통과한 L1m, 가장 안쪽 사슬 병합 | `structural` |
| 더 바깥 사슬 병합, 미확인 대체, 위치 미상의 L1m | `heuristic` |

## Acceptance Criteria

### AC-CORE-1 — 개발 브랜치 흐름

- 기능 PR이 develop에, develop이 다른 PR로 main에 병합된 이력에서 기능 커밋은 기능 PR 번호를 `structural`로 받는다

### AC-CORE-2 — 이슈 번호 제목

- 사람이 커밋한 `(#N)` 제목만 있는 main 커밋은 N을 `heuristic`으로 받고, GitHub이 커밋한 같은 제목은 `exact`로 받는다

### AC-CORE-3 — 소유자 확인

- 다른 소유자의 안쪽 병합 번호는 거부되고, 바깥 번호가 있으면 그 번호를 `heuristic`으로, 없으면 거부 번호를 `heuristic`으로 받는다
- 거부 번호로 받은 PR 노드에는 원격 정보로 만든 `prUrl`이 없다
- 플랫폼 어댑터가 그 병합을 병합된 PR로 확인하면 번호를 `exact`로 받는다

## Last Updated

PR 조회 순서, 로컬 판정 규칙, 신뢰도 표, 또는 core의 공개 함수가 바뀔 때 갱신한다.
