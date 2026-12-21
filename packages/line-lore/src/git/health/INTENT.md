# health — git 환경 상태 점검

## Purpose

git 버전, commit-graph, bloom filter 지원, 얕은 클론·부분 클론 여부를 점검해 성능 저하 요인과 개선 힌트를 돌려준다.

## Conventions

- 점검 실패는 예외로 전파하지 않고 보고서의 값과 힌트로 표현한다
- git 호출은 실행 모듈을 통해서만 한다

## Boundaries

### Always do

- 저장소 상태를 변경하지 않는다(읽기 전용 점검)
- 외부 소비자는 `index.ts`를 통해서만 가져온다

### Ask first

- 점검 항목이나 최소 버전 기준 변경

### Never do

- 점검 중 `git commit-graph write` 같은 쓰기 명령 실행
- 점검 실패로 추적 전체를 중단
