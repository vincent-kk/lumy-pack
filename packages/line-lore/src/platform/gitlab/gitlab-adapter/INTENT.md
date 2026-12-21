# gitlab-adapter — gitlab.com 어댑터

## Purpose

`glab` CLI로 gitlab.com의 MR 조회, 이슈 검색, 인증 확인, 속도 제한 조회를 구현한다. self-hosted 어댑터의 기반 클래스이기도 하다.

## Conventions

- 호스트 이름은 생성 옵션으로 받고 기본값만 gitlab.com이다
- `GITLAB_TOKEN` 환경 변수가 있으면 인증된 것으로 본다
- API 요청은 `RequestScheduler`를 거치고, 속도 제한 상태면 조회하지 않는다

## Boundaries

### Always do

- 병합된 MR만 후보로 삼아 병합 시각 순으로 고른다
- 실패는 null이나 빈 결과로 돌려준다

### Ask first

- GraphQL 지원 추가
- `PlatformAdapter` 계약에 맞지 않는 공개 메서드 추가

### Never do

- 토큰 하드코딩이나 로그 출력
- 스케줄러를 거치지 않는 API 호출
