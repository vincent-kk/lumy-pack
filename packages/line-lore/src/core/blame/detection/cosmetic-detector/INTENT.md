# cosmetic-detector — 코스메틱 diff 판정

## Purpose

커밋 diff가 공백, import 재정렬, 포맷팅만 바꾼 코스메틱 변경인지 판정하고 이유를 함께 돌려준다.

## Conventions

- diff 텍스트를 판정하는 함수는 순수하게 유지하고, diff를 읽어 오는 git 호출은 별도 함수로 둔다
- import 재정렬을 공백보다 먼저 확인한다(더 구체적인 이유 우선)

## Boundaries

### Always do

- 판정 결과에 구조화된 이유를 담는다
- diff는 `commitDiffArgs`로 구한 첫 부모 기준 diff만 쓴다

### Ask first

- 새 코스메틱 분류 추가

### Never do

- 기능적 코드 변경을 코스메틱으로 분류
- 판정 함수 안에서 git 실행
