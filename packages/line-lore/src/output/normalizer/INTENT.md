# normalizer — 응답 봉투 생성

## Purpose

성공, 부분 성공, 오류 응답을 `NormalizedResponse` 봉투로 만든다.

## Conventions

- 봉투의 `version`은 호출자가 매개변수로 넘긴 값이다

## Boundaries

### Always do

- 같은 입력에 같은 봉투 필드를 채운다(`timestamp` 제외)
- output 밖의 소비자는 `output/index.ts`를 거친다

### Ask first

- `NormalizedResponse` 필드 추가나 의미 변경

### Never do

- `src/version.ts`를 직접 가져와 버전 읽기
- 출력이나 프로세스 종료 같은 부수 효과
