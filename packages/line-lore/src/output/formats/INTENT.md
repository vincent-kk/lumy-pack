# formats — 추적 결과 출력 형식

## Purpose

`TraceFullResult`를 사람용, JSON, LLM용, 조용한(PR 번호만) 출력 문자열로 바꾼다.

## Conventions

- LLM 형식은 `normalizer`의 `NormalizedResponse` 봉투를 쓰고, 버전은 호출자가 넘긴 값을 쓴다

## Boundaries

### Always do

- 형식 함수는 입력 결과만 읽고 문자열을 돌려준다
- output 밖의 소비자는 `output/index.ts`를 거친다

### Ask first

- 기존 출력 형식의 필드나 순서 변경

### Never do

- 출력 함수 안에서 git이나 플랫폼 호출
- `src/version.ts`를 직접 가져와 버전 읽기
