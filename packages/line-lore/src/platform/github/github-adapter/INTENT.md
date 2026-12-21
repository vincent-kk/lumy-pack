# github-adapter — github.com 어댑터

## Purpose

`gh` CLI로 github.com의 PR 조회, 이슈 검색, 인증 확인, 속도 제한 조회를 구현한다. Enterprise 어댑터의 기반 클래스이기도 하다.

## Conventions

- 호스트 이름은 생성 옵션으로 받고 기본값만 github.com이다
- `getPRForCommit`만 `RequestScheduler.isRateLimited()`를 확인하고, 속도 제한 상태면 조회하지 않는다. `getRateLimit`은 조회한 한도를 스케줄러에 기록한다. 나머지 메서드는 `gh`를 직접 호출한다

## Boundaries

### Always do

- 병합된 PR만 후보로 삼아 병합 시각 순으로 고른다
- 토큰은 CLI가 관리하며 이 코드는 값을 저장하지 않는다

### Ask first

- `gh` CLI에서 REST 직접 호출로 전환
- `PlatformAdapter` 계약에 맞지 않는 공개 메서드 추가

### Never do

- 토큰 하드코딩이나 로그 출력
- 속도 제한 상태에서 `getPRForCommit`이 `gh`를 호출하는 일
