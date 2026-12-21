# blame-parser — blame porcelain 파서

## Purpose

`git blame --porcelain` 출력을 라인별 `BlameResult` 목록으로 바꾼다.

## Conventions

- 커밋 메타데이터는 커밋의 첫 등장에만 출력되므로 커밋별로 기억해 재사용한다
- 경계 커밋과 경로 인용(C 스타일)을 처리한다

## Boundaries

### Always do

- 입력 문자열만으로 결과를 계산한다(부수 효과 없음)
- 외부 소비자는 `index.ts`를 통해서만 가져온다

### Ask first

- porcelain 외 다른 blame 출력 형식 지원

### Never do

- 헤더 줄의 고정 순서 가정
- git 실행이나 파일시스템 접근
