# commit-diff — 커밋 diff 인자 생성

## Purpose

커밋 하나가 도입한 diff를 첫 부모 기준으로 출력하는 git 인자 목록을 만든다. 루트 커밋과 병합 커밋도 같은 기준으로 다룬다.

## Conventions

- 인자만 만들고 실행하지 않는다: 실행은 호출자가 `gitExec`나 `gitPipe`로 한다
- `log.showRoot=false` 같은 사용자 설정과 무관하게 루트 diff를 유지한다

## Boundaries

### Always do

- 커밋의 diff가 필요한 모든 호출자는 이 인자 생성기를 공유한다
- 외부 소비자는 `index.ts`를 통해서만 가져온다

### Ask first

- 출력 형식이나 부모 기준 변경(여러 소비자의 판정이 달라진다)

### Never do

- 이 디렉터리에서 프로세스 실행
- `<sha>^..<sha>` 범위 표기로 대체
