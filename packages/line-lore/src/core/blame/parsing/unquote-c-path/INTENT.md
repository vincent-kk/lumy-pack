# unquote-c-path — C 스타일 경로 복원

## Purpose

git이 C 스타일로 인용한 경로(비ASCII나 특수 문자 포함)를 원래 경로 문자열로 복원한다.

## Conventions

- 인용되지 않은 값은 그대로 돌려준다
- 8진 바이트 이스케이프는 바이트로 모은 뒤 UTF-8로 해석한다

## Boundaries

### Always do

- 입력만으로 결과를 계산하는 순수 함수로 유지한다
- 외부 소비자는 `index.ts`를 통해서만 가져온다

### Ask first

- 지원하는 이스케이프 집합 변경

### Never do

- 잘못된 이스케이프에서 예외 던지기
- git 실행이나 파일시스템 접근
