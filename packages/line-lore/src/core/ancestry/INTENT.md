# ancestry — 머지 사슬 탐색

## Purpose

blame 커밋 c가 기준 참조의 첫 부모 사슬 위에 있는지 판정하고, 사슬 밖이면 c를 들여온 병합 사슬(바깥 → 안쪽)을 만든다. 병합 제목에서 PR 번호와 `from <owner>/` 소유자를 읽는다.

## Structure

| 경로 | 역할 |
|------|------|
| `ancestry.ts` | git 호출: 커밋 사실 읽기, 기준 참조 고르기, 조상 그래프 읽기 |
| `merge-chain.ts` | 순수 함수: 사슬 위치 판정과 병합 사슬 만들기(git 없이 맵만 받음) |

## Conventions

- 조상 그래프는 `git log --ancestry-path c..<base>` 한 번으로 읽어 메모리에서 판정한다
- 기준 참조는 c가 `refs/remotes/<remote>/HEAD`의 조상이면 그 참조, 아니면 `HEAD`
- `extractPRFromMergeMessage(subject, platform?)` — platform-aware 패턴 매칭으로 교차 플랫폼 오탐 방지

## Boundaries

### Always do

- "Merge pull request #N", `(#N)`, GitLab, Azure DevOps 병합 제목을 모두 지원
- 판정할 수 없으면 위치 미상으로 돌려주고 예외를 던지지 않음

### Ask first

- 새로운 머지 메시지 패턴 추가
- 기준 참조 순서 변경

### Never do

- 특정 머지 전략 가정
- 병합 후보마다 git 프로세스를 따로 띄우기
