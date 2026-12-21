# 플랫폼 어댑터 명세

## Requirements

- git 리모트 URL(주소 형식, scp 형식)에서 플랫폼 자동 감지
- 모든 플랫폼에 걸친 통합 `PlatformAdapter` 인터페이스 제공
- ETag를 통한 속도 제한 및 조건부 요청 처리
- 플랫폼 판별이 끝나기 전에는 `gh`·`glab`을 부르지 않는다
- 호스트 판별 우선순위(위에서 아래):
  1. `github.com` → `github`, `gitlab.com` → `gitlab` (호스트는 소문자로 비교)
  2. git 설정 `line-lore.<host>.platform` (값: `github`, `github-enterprise`, `gitlab`, `gitlab-self-hosted`). `<host>`는 소문자로 쓴다. git은 이 부분을 대소문자를 가려 맞춘다
  3. 점으로 나눈 라벨 중 하나가 `gitlab`으로 시작하면 `gitlab-self-hosted`
  4. 그 밖은 `unknown`이고 `GitHubEnterpriseAdapter`를 쓴다

## API Contracts

- `detectPlatformAdapter(options?: { cwd?: string; remoteName?: string }): Promise<{ adapter: PlatformAdapter; remote: RemoteInfo }>` — 리모트 해석, 호스트 판별, 어댑터 생성
- `createAdapter(remote, remoteName?, cwd?): PlatformAdapter` — `remote.platform`에 맞는 어댑터
- `buildPullRequestUrl(remote: RemoteInfo, prNumber: number): string` — GitLab 계열은 `https://<host>/<owner>/<repo>/-/merge_requests/<n>`, 그 밖은 `https://<host>/<owner>/<repo>/pull/<n>`
- `PlatformAdapter` (`types/platform.ts`):
  - `checkAuth(): Promise<AuthStatus>` — 인증 확인
  - `getPRForCommit(sha): Promise<PRInfo | null>` — 커밋을 담은 병합된 PR 중 가장 먼저 병합된 것
  - `getPRCommits(prNumber): Promise<string[]>`
  - `getLinkedIssues(prNumber): Promise<IssueInfo[]>`
  - `getLinkedPRs(issueNumber): Promise<PRInfo[]>`
  - `getRateLimit(): Promise<RateLimitInfo>`

## Acceptance Criteria

### AC-PLAT-1 — 자체 호스팅 GitLab

- `gitlab.example.com` 원격은 `GitLabSelfHostedAdapter`를 받고, 판별 중에 `gh`가 불리지 않는다

### AC-PLAT-2 — 설정 덮어쓰기

- `line-lore.<host>.platform`이 있으면 이름 규칙보다 그 값이 이긴다

### AC-PLAT-3 — PR 선택

- 병합된 PR이 여럿이면 체크아웃한 브랜치와 상관없이 가장 먼저 병합된 PR을 돌려준다

## Last Updated

호스트 판별 규칙, 설정 키, `PlatformAdapter` 인터페이스, 또는 `buildPullRequestUrl`의 주소 형식이 바뀔 때 갱신한다.
