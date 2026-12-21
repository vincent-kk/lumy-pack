# pr-lookup — PR 해석

## Purpose

다중 전략 접근으로 커밋 SHA를 원본 PR로 해석한다: 캐시 → API direct → 로컬 판정(L3g: 커미터 확인, 소유자 확인, 가장 안쪽 병합) → patch-id.

## Structure

| 경로 | 역할 |
|------|------|
| `index.ts` | 배럴 익스포트 |
| `pr-lookup.ts` | 계층적 해석 전략의 `lookupPR()` |
| `types/` | 답의 타입(`PRLookupResult`, `ResolvedVia`) — 순환 참조를 피하려고 따로 둠 |
| `local-rules/` | 로컬 판정(L3g) 단계별 함수, `resolve-local-pr.ts`가 입구 |

## Conventions

- `ShardedCache`(이름공간 `pr-v2`)를 통해 결과 캐싱
- Level 0(캐시만) ~ Level 2(전체 API)에서 동작
- `PRLookupResult`는 어떤 전략이 찾았는지(`resolvedVia`)와 신뢰도(`confidence`)를 함께 싣는다
- 순서와 신뢰도 표는 `core/DETAIL.md`가 정한다

## Boundaries

### Always do

- API 호출 전 캐시 확인
- null 어댑터 처리 (Level 0 동작)

### Ask first

- 해석 전략 순서 변경

### Never do

- API 호출 전 캐시 조회 건너뛰기
- 원격 HEAD가 포함한 커밋의 PR 선택을 체크아웃한 브랜치로 바꾸기
