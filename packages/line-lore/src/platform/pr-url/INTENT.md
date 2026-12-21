# pr-url — PR·MR 웹 주소 생성

## Purpose

리모트 정보와 번호로 풀 리퀘스트(GitHub 계열) 또는 머지 리퀘스트(GitLab 계열)의 웹 주소를 만든다.

## Conventions

- 플랫폼 종류만으로 주소 형태를 고른다
- 네트워크 호출 없이 문자열만 계산한다

## Boundaries

### Always do

- 새 플랫폼 변종은 주소 형태가 어느 쪽인지 함께 정한다
- 외부 소비자는 `index.ts`를 통해서만 가져온다

### Ask first

- 새 플랫폼의 주소 형태 추가

### Never do

- 어댑터나 API 호출에 의존
- 호스트 이름 하드코딩
