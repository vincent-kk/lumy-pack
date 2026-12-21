# src — line-lore 소스 루트

## Purpose

line-lore 라이브러리 및 CLI의 진입점. 4단계 파이프라인(Blame → 코스메틱 감지 → 조상 추적 → PR 조회)을 오케스트레이션하여 코드 라인을 원본 Pull Request로 추적한다.

## Conventions

- ESM 모듈, import 경로에 `.js` 확장자 사용
- `@/` 경로 별칭은 이 소스 루트를 가리킨다(시험과 빌드 설정이 같은 별칭을 쓴다)
- 모든 공개 타입은 `types/`에서 재익스포트

## Boundaries

### Always do

- 공개 API는 반드시 패키지 진입점을 통해서만 익스포트
- 도메인 에러는 `LineLoreError` 사용

### Ask first

- 파이프라인 오케스트레이터에 새로운 파이프라인 단계 추가
- 새로운 플랫폼 어댑터 추가

### Never do

- 프로덕션 코드에서 시험 폴더 임포트
- 캐시 모듈과 git 모듈 밖에서 직접 파일시스템 접근
