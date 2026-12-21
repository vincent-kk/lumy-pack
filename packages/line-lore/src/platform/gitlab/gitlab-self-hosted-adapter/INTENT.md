# gitlab-self-hosted-adapter — GitLab self-hosted 어댑터

## Purpose

필수 호스트 이름을 받아 `GitLabAdapter`의 동작을 self-hosted 인스턴스에 그대로 적용하고 플랫폼 종류만 구분한다.

## Conventions

- 동작은 부모 어댑터에서 상속하고, 이 클래스는 호스트 지정과 플랫폼 표지만 맡는다

## Boundaries

### Always do

- 호스트 이름을 반드시 받는다
- 동작 변경이 필요하면 부모 어댑터에서 옵션으로 푼다

### Ask first

- self-hosted에만 있는 동작 추가

### Never do

- 기본 호스트로 gitlab.com 가정
- 부모의 API 호출 로직 복제
