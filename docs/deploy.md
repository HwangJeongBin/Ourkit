# 배포 안내 (스테이징 → 운영)

Fly.io 도쿄(nrt) 리전에 앱 두 개(`api`, `web`)와 같은 리전의 Postgres를 둡니다.
아직 도메인이 없어서 실제 배포는 하지 않았습니다. 아래 순서는 도메인과 Fly 계정이 준비되면 진행합니다.
가격과 리전은 배포 직전에 다시 확인합니다.

## 예상 비용 (2026-12-04 확인, 배포 직전에 다시 확인)
| 항목 | 설정 | 월 비용(대략) |
|---|---|---|
| api | shared-cpu-1x 512MB, 항상 1대 켜 둠, nrt(도쿄는 미국보다 약 1.3배) | 약 $4.8 |
| web | shared-cpu-1x 256MB, 요청이 없으면 꺼짐 | $0 ~ $2.9 |
| Postgres | Managed Postgres Developer(노드 2개, 하루 1회 백업, 15분 동안 연결이 없으면 멈춤) | $4 |
| IPv4(공유)·인증서(10개까지) | | 무료 |
| 합계 | Free 플랜은 카드를 등록하면 매달 $5만큼 무료 | 실제 청구는 약 $5 안팎 |
- 리소스를 만들기 전에는 요금이 나가지 않습니다. 머신이 꺼져 있을 때는 디스크 값(1GB당 월 $0.15)만 나갑니다.
- `fly deploy` 는 처음 배포할 때 머신을 2대 만들 수 있으므로, 스테이징에서는 `--ha=false` 를 붙여 1대만 만듭니다.
- 도메인은 별도로 1년 단위로 결제합니다(.com 약 $11/년).

## 사용자가 준비할 것
1. 도메인. 예: `ourkit.app`, API는 `api.ourkit.app`
2. Fly.io 계정과 결제 수단. `flyctl` 설치 후 `fly auth login`
   - Windows 설치: `powershell -Command "iwr https://fly.io/install.ps1 -useb | iex"`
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
fly deploy . -c apps/api/fly.toml --dockerfile apps/api/Dockerfile --ha=false
fly deploy . -c apps/web/fly.toml --dockerfile apps/web/Dockerfile --ha=false --build-arg VITE_API_ORIGIN=https://api.<도메인>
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
