# merge-chain — 순수 병합 사슬 판정

## Purpose

조상 그래프 맵만 받아 커밋이 기준 참조의 첫 부모 사슬 위에 있는지 판정하고, 사슬 밖이면 그 커밋을 들여온 병합 사슬을 만든다. 또한 `Merge pull request #N from <owner>/` 형식의 병합 커밋 제목에서 소유자를 읽는 `readMergeOwner`를 제공한다.

## Conventions

- git을 호출하지 않는 순수 함수로 유지한다: 입력은 그래프와 값, 출력은 판정 결과
- 판정할 수 없으면 예외 대신 위치 미상을 돌려준다

## Boundaries

### Always do

- 입력 그래프를 변경하지 않는다
- 외부 소비자는 `index.ts`를 통해서만 가져온다

### Ask first

- 병합 제목 패턴 추가·변경
- 탐색 깊이 상한 변경

### Never do

- git 프로세스 실행이나 파일시스템 접근
- 특정 병합 전략 가정
