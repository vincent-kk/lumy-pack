# remote — 리모트 URL 해석

## Purpose

git 리모트 URL을 호스트, 소유자, 저장소, 플랫폼으로 해석한다. 지원하는 주소 형식은 URL 형태와 scp 형태다.

## Conventions

- 결과에서 사용자 정보와 포트를 버리고 호스트는 소문자로 만든다
- 에러 메시지와 컨텍스트에는 자격 증명을 가린 URL만 담는다

## Boundaries

### Always do

- 해석할 수 없는 주소는 `INVALID_REMOTE_URL`로 거부한다
- 외부 소비자는 `index.ts`를 통해서만 가져온다

### Ask first

- 지원 주소 형식이나 플랫폼 감지 규칙 변경

### Never do

- 비밀번호나 토큰이 든 URL을 그대로 에러에 담기
- 로컬 경로와 `file://` 수락
