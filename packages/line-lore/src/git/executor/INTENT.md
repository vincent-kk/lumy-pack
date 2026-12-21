# executor — 프로세스 실행 경계

## Purpose

git과 외부 CLI 실행을 한 곳에 모아 타임아웃, 허용 종료 코드, 미종료 프로세스를 일관된 `LineLoreError`로 바꾼다.

## Conventions

- git은 `gitExec`·`gitPipe`, git이 아닌 CLI는 `shellExec`로 구분한다
- 비정상 종료는 허용 종료 코드가 아니면 에러로 바꾸고, 저장소가 아님은 전용 코드로 구분한다

## Boundaries

### Always do

- 프로세스 실행은 이 모듈을 통해서만 한다
- 타임아웃이나 버퍼 초과도 에러로 바꾼다

### Ask first

- 기본 타임아웃이나 에러 코드 매핑 변경
- 새 실행 함수 추가

### Never do

- 다른 곳에서 `execa` 직접 호출
- 실패한 프로세스를 성공 결과로 돌려주기
