# line-lore src 명세

## Requirements

- 결정론적 4단계 파이프라인을 통해 모든 코드 라인을 원본 PR로 추적
- CLI 및 프로그래매틱 API 사용 지원
- 운영 수준 0–2에 걸친 우아한 성능 저하
- 멀티 플랫폼 지원 (GitHub, GitLab, Enterprise 변형)
- 대상 파일의 위치에서 저장소를 찾는다. 넘겨받은 `cwd`가 저장소를 하위 폴더로 품은 상위 폴더여도 추적한다

## API Contracts

- `trace(options: TraceOptions): Promise<TraceFullResult>` — 메인 파이프라인 진입점
  - 파일의 실제 경로(`realpath`)가 속한 저장소 뿌리를 `git rev-parse --show-toplevel`로 찾아 그곳에서 git을 실행한다. 찾지 못하면 입력 `file`·`cwd`를 그대로 쓴다
  - PR 노드의 `prUrl`은 플랫폼 API가 준 주소이고, API가 주지 않았으면 원격 정보로 만든 주소(`buildPullRequestUrl`)다. 원격 플랫폼이 `unknown`이거나 소유자 확인에서 거부된 번호이면 만들지 않는다
  - 한 커밋에 병합된 PR이 여럿이면 Level 2(API)는 가장 먼저 병합된 PR을 고른다. 체크아웃한 브랜치는 보지 않는다. API가 없으면 로컬 규칙이 `refs/remotes/<remote>/HEAD` 사슬의 PR을 고르므로 답이 다를 수 있다
- `health(): Promise<HealthReport>` — 시스템 기능 확인
- `clearCache(): Promise<void>` — 모든 캐시 데이터 제거
- `graph(options: GraphOptions): Promise<GraphResult>` — PR/이슈 관계 그래프 탐색
  - `GraphOptions`: `{ type: 'pr' | 'issue'; number: number; depth?: number; remote?: string; cwd?: string }`
  - `cwd`를 주면 플랫폼 판별과 모든 git·gh 하위 프로세스가 그 폴더에서 돈다
  - `GraphResult`: `{ nodes: TraceNode[]; edges: Array<{ from: string; to: string; relation: string }> }`
- `traverseIssueGraph(adapter, type, number, options?): Promise<GraphResult>` — 내부 그래프 탐색 엔진
- `BlameResult.isBoundary?: boolean` — blame 범위의 경계 커밋(porcelain `boundary` 줄)이면 `true`. 파서는 항상 값을 채운다
- `BlameResult.originalFile?: string` — 줄이 blame된 커밋에서 있던 경로가 요청한 경로와 다를 때 그 경로(저장소 뿌리 기준, C 따옴표를 푼 값)
- `PlatformAdapter.getPRForCommit(sha)` — 병합된 PR 중 가장 먼저 병합된 것

## Acceptance Criteria

### AC-SRC-1 — 상위 작업 폴더

- 저장소를 하위 폴더로 품은 상위 폴더를 `cwd`로, 파일을 절대 경로로 준 `trace()`가 커밋 노드를 낸다

### AC-SRC-2 — 그래프 작업 폴더

- 프로세스 작업 폴더가 `/`여도 `graph({ cwd })`가 `NOT_GIT_REPO`로 실패하지 않는다

### AC-SRC-3 — PR 주소

- 플랫폼을 아는 인증되지 않은 원격(Level 1)에서 병합 제목으로 찾은 PR 노드에 `prUrl`이 있다
- 플랫폼이 `unknown`인 원격에서 찾은 PR 노드에는 `prUrl`이 없다

## Last Updated

공개 함수(`trace`, `graph`, `health`, `clearCache`, `traverseIssueGraph`)의 동작이나 공개 타입의 필드 의미가 바뀔 때 갱신한다.
