# 배포 안내 (스테이징 → 운영)

Fly.io 도쿄(nrt) 리전에 앱 두 개(`api`, `web`)와 같은 리전의 Postgres를 둡니다.
아직 도메인이 없어서 실제 배포는 하지 않았습니다. 아래 순서는 도메인과 Fly 계정이 준비되면 진행합니다.
가격과 리전은 배포 직전에 다시 확인합니다.

## 사용자가 준비할 것
1. 도메인. 예: `ourkit.app`, API는 `api.ourkit.app`
2. Fly.io 계정과 결제 수단. `flyctl` 설치 후 `fly auth login`
3. 카카오 디벨로퍼스에서 다음 항목을 추가합니다.
   - Redirect URI: `https://api.<도메인>/v1/auth/kakao/callback`
   - 사이트 도메인: `https://<도메인>`

## 처음 한 번
```sh
# 1) 앱 만들기(이름은 바꿔도 됩니다. 바꾸면 fly.toml 의 app 도 함께 바꿉니다)
fly apps create ourkit-api-staging
fly apps create ourkit-web-staging

# 2) Postgres. Fly Managed Postgres 를 만들고 api 앱에 연결합니다(DATABASE_URL 시크릿이 생깁니다).
#    명령은 Fly 문서에서 최신 방법을 확인합니다.

# 3) 비밀 값은 파일에 쓰지 않고 시크릿으로 넣습니다.
fly secrets set -a ourkit-api-staging KAKAO_REST_API_KEY=... KAKAO_CLIENT_SECRET=...
```

`fly.toml` 의 `[env]` 에 도메인 값을 채웁니다.
- api: `API_ORIGIN=https://api.<도메인>`, `WEB_ORIGIN=https://<도메인>`, `COOKIE_DOMAIN=<도메인>`
- web: `WEB_ORIGIN=https://<도메인>`, `API_INTERNAL_ORIGIN=https://api.<도메인>`

## 배포 (저장소 루트에서)
```sh
fly deploy . -c apps/api/fly.toml --dockerfile apps/api/Dockerfile
fly deploy . -c apps/web/fly.toml --dockerfile apps/web/Dockerfile --build-arg VITE_API_ORIGIN=https://api.<도메인>
```
- api는 새 버전을 띄우기 전에 `release_command` 로 DB 마이그레이션을 실행합니다.
- 운영(`NODE_ENV=production`)에서는 `DEV_LOGIN=1` 이면 서버가 시작을 거부합니다. 웹 빌드에도 개발용 로그인을 넣지 않습니다.

## 도메인 연결
```sh
fly certs add -a ourkit-web-staging <도메인>
fly certs add -a ourkit-api-staging api.<도메인>
```
DNS에 Fly가 안내하는 A·AAAA(또는 CNAME) 레코드를 넣습니다.

## 배포 뒤 확인
- `https://api.<도메인>/health` → `{"ok":true}`
- `https://<도메인>/healthz` → `ok`
- 카카오 로그인 → 내 공간 → 앱 만들기 → 링크 켜기 → 휴대폰 카카오톡으로 링크 보내기 → 미리보기 제목이 앱 제목인지 확인
- 카카오톡 인앱 브라우저에서 로그인이 필요한 화면을 열었을 때 자동 로그인이 되는지 확인

## 로컬에서 이미지 확인
```sh
docker build -f apps/api/Dockerfile -t ourkit-api:local .
docker build -f apps/web/Dockerfile --build-arg VITE_API_ORIGIN=http://localhost:8787 -t ourkit-web:local .
```
