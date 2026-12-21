# git — Git 작업

## Purpose

Git CLI 상호작용을 캡슐화한다. 명령 실행, 리모트 URL 파싱, Git 헬스 체크(버전 감지, bloom filter 지원)를 포함한다.

## Conventions

- git 명령은 `gitExec()`, 비-git CLI(gh, glab)는 `shellExec()`을 통해 일관된 에러 처리
- 호출별 타임아웃 및 허용 종료 코드 설정 가능
- 리모트 해석 결과에는 사용자 정보와 포트를 남기지 않는다

## Boundaries

### Always do

- git 서브프로세스에 `gitExec()`, git 파이프에 `gitPipe()`, 외부 CLI에 `shellExec()` 사용
- 비정상 종료 코드를 우아하게 처리

### Ask first

- 새로운 git 서브커맨드 래퍼 추가

### Never do

- `executor/` 외부에서 `execa(...)` 직접 호출
