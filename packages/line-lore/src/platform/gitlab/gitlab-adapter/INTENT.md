# gitlab-adapter — gitlab.com 어댑터

## Purpose

`glab` CLI로 gitlab.com의 MR 조회, 이슈 검색, 인증 확인을 구현한다. self-hosted 어댑터의 기반 클래스이기도 하다.

## Conventions

- 호스트 이름은 생성 옵션으로 받고 기본값만 gitlab.com이다
- `GITLAB_TOKEN` 환경 변수가 있으면 인증된 것으로 본다
- `getPRForCommit`만 `RequestScheduler.isRateLimited()`를 확인한다. GitLab 어댑터는 스케줄러에 한도를 기록하지 않으므로 기본 생성 상태에서는 이 확인이 막지 않는다. 나머지 메서드는 `glab`을 직접 호출한다

## Boundaries

### Always do

- 병합된 MR만 후보로 삼아 병합 시각 순으로 고른다
- 실패는 null이나 빈 결과로 돌려준다

### Ask first

- GraphQL 지원 추가
- `PlatformAdapter` 계약에 맞지 않는 공개 메서드 추가
- 나머지 `glab` 호출에 스케줄러 확인 추가, 또는 `getRateLimit`을 실제 조회로 변경

### Never do

- 토큰 하드코딩이나 로그 출력
