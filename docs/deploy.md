# 배포 안내 (Cloudflare Workers + Neon 싱가포르)

화면과 API를 **Worker 하나**(`apps/worker`)로 같은 주소에서 내보내고, DB는 **Neon Postgres(AWS 싱가포르)** 에 **Hyperdrive**(쿼리 캐시 끔)로 연결합니다.
본 주소는 `https://ourkit.app`(2026-12-13~), 직접 만든 앱 실행 칸은 `https://ourkit.ourkit-dev.workers.dev`(`RUN_ORIGIN`)입니다. 옛 workers.dev 주소의 화면·링크는 본 주소로 넘어갑니다.
결정 이유는 `docs/decisions.md` 의 "운영 (2026-12-04 Workers 전환)" 을 봅니다.

## 비용 (2026-12-04 기준 가정, 가입할 때 다시 확인)
| 항목 | 무료 범위 | 넘으면 |
|---|---|---|
| Workers Free | Worker 실행 하루 10만 요청, 요청당 CPU 10ms. 정적 파일 요청은 세지 않음 | 그날은 오류(429/1027). 청구는 없음. Workers Paid(월 $5)로 올려야 늘어남 |
| Hyperdrive | 무료 플랜에서 하루 10만 쿼리 | 그날은 DB 쿼리 실패. Workers Paid 로 올리면 제한 없음 |
| Rate Limiting 바인딩 | 무료 | — |
| Neon Free | 저장 0.5GB 안팎, 월 100 CU-시간, 5분 동안 쓰지 않으면 멈춤(다음 요청에 수백 ms 깨어나는 시간) | 청구 대신 한도에 걸리면 멈추거나 쓰기가 막힘. 유료(Launch)는 사용량 과금 |
| 도메인 | `ourkit.app`(Sav) | 첫해 $4.99, 2년째 $14.76 |
- **카드 등록 없이 시작합니다.** Cloudflare·Neon 모두 무료 플랜은 결제 수단이 필요 없고, 한도를 넘어도 자동 청구가 되지 않습니다.
- 돈이 나가는 시점은 ① Workers Paid($5/월)로 올릴 때, ② Neon 유료로 올릴 때, ③ 도메인을 살 때뿐이며, 모두 직접 결제해야 일어납니다.
- 하루 10만 쿼리: 페이지 하나가 API 2~3개, 쓰기 하나가 쿼리 7~8개이므로 하루 수천 명 규모까지는 여유가 있다고 봅니다(측정 뒤 갱신).

## 사용자가 준비할 것 (둘 다 무료)
1. Cloudflare 계정 → 대시보드에서 Workers 의 `workers.dev` 서브도메인 정하기
2. Neon 계정 → 프로젝트 만들기. **Region: AWS Asia Pacific (Singapore)**, Postgres 버전은 기본값
   - Connection string 에서 **pooled 가 아닌 직접 연결(Direct)** 주소를 복사합니다(Hyperdrive 가 풀링을 맡음).
3. 카카오 디벨로퍼스(첫 배포 뒤 주소가 정해지면)
   - Redirect URI: `https://<주소>/v1/auth/kakao/callback`
   - 사이트 도메인: `https://<주소>`

## 처음 한 번 (저장소 루트에서)
```sh
# 1) Cloudflare 로그인(브라우저가 열림)
pnpm --filter @ourkit/worker exec wrangler login

# 2) DB 테이블 만들기: Neon 직접 연결 주소로 마이그레이션
#    PowerShell:  $env:DATABASE_URL="<Neon 직접 연결 URL>"; pnpm --filter @ourkit/api db:migrate:deploy
DATABASE_URL="<Neon 직접 연결 URL>" pnpm --filter @ourkit/api db:migrate:deploy

# 3) Hyperdrive 만들기(캐시 끔). 출력되는 id 를 apps/worker/wrangler.jsonc 의 hyperdrive[0].id 에 넣습니다.
pnpm --filter @ourkit/worker exec wrangler hyperdrive create ourkit-db --connection-string="<Neon 직접 연결 URL>" --caching-disabled

# 4) 카카오 비밀 값은 파일에 쓰지 않고 시크릿으로 넣습니다(프롬프트에 붙여 넣기).
pnpm --filter @ourkit/worker exec wrangler secret put KAKAO_REST_API_KEY
pnpm --filter @ourkit/worker exec wrangler secret put KAKAO_CLIENT_SECRET

# 5) HTML 앱 실행 표 서명 키(32자 이상 무작위). 없으면 Worker 가 시작하지 않습니다. 값은 화면에 내지 않습니다.
openssl rand -base64 48 | pnpm --filter @ourkit/worker exec wrangler secret put RUN_TICKET_SECRET
```
- 실행 표 키를 바꾸면 이미 열려 있던 HTML 앱은 다음 새로고침 때 새 표를 받아 다시 열립니다(최대 10분짜리 표만 무효가 됨).
- Neon URL 은 비밀 값입니다. 명령 기록에 남는 것이 싫으면 Neon 대시보드에서 비밀번호를 한 번 바꾸고 Hyperdrive 를 `wrangler hyperdrive update` 로 갱신합니다.
- 만든 뒤 `pnpm --filter @ourkit/worker exec wrangler hyperdrive get <id>` 에서 `"caching": { "disabled": true }` 인지 확인합니다. false 면 `wrangler hyperdrive update <id> --caching-disabled true`.
- PowerShell 에서 `pnpm` 이 실행 정책 오류로 막히면 `pnpm.cmd` 로 실행합니다. 연결 주소는 `$env:DATABASE_URL = Read-Host "Neon Direct URL"` 로 받아 명령 기록에 남기지 않습니다.
- Hyperdrive id 는 비밀 값이 아니므로 `wrangler.jsonc` 에 커밋해도 됩니다.

## 배포
```sh
pnpm --filter @ourkit/worker run deploy   # `pnpm deploy` 는 pnpm 자체 명령이라 run 을 붙입니다
```
- 화면을 `VITE_API_ORIGIN=""`(같은 주소의 `/v1` 을 부름), 개발용 로그인 없이 빌드한 뒤 `wrangler deploy` 합니다.
- 배포 버전에 git 커밋을 붙입니다(`scripts/deploy.mjs`): 태그 = 짧은 sha, 메시지 = 커밋 제목. 배포에 들어가는 코드에 커밋 안 된 변경이 있으면 태그 끝에 `-dirty` 가 붙고 경고가 나옵니다. 가능하면 커밋한 뒤 배포합니다.
- 배포 기록: `pnpm --filter @ourkit/worker exec wrangler deployments list`. 되돌리기: `wrangler rollback <버전 id>`.
- 첫 배포 뒤 나온 주소로 `wrangler.jsonc` 의 `vars.API_ORIGIN`·`WEB_ORIGIN` 을 바꾸고 한 번 더 배포합니다.
- 운영(`NODE_ENV=production`)에서 `DEV_LOGIN=1` 이면 Worker 가 요청을 거부합니다(설정 검증 실패).
- 스키마를 바꾼 배포는 **마이그레이션을 먼저**(처음 한 번의 2번 명령) 하고 배포합니다. 마이그레이션은 이전 코드와도 동작하게(컬럼 추가 먼저, 삭제는 다음 배포) 씁니다.

## 배포 뒤 확인
- `https://<주소>/health` → `{"ok":true,"release":"<배포한 커밋 sha>"}`, `https://<주소>/healthz` → `ok`
- 카카오 로그인 → 공간(새 계정은 '누구와 쓸까요?'에서 고름) → 앱 만들기 → 링크 켜기 → 휴대폰 카카오톡으로 링크 보내기 → 미리보기 제목이 앱 제목인지
- 카카오톡 인앱 브라우저에서 로그인이 필요한 화면을 열었을 때 자동 로그인이 되는지

## 실행 위치(placement) 측정 — 서울에서
질문·답변 앱을 하나 만들고 링크를 켠 뒤, 링크 토큰(`/l/` 뒤 22자)으로 잽니다.
```sh
pnpm --filter @ourkit/worker measure --base https://<주소> --link <링크 토큰> --label 기본
```
1. `wrangler.jsonc` 에 placement 없음 → 측정(`--label 기본`)
2. `"placement": { "mode": "smart" }` → 배포, 몇 분 동안 요청을 보낸 뒤 측정(`--label smart`). 응답 헤더 `cf-placement` 로 실제 위치 확인
3. `"placement": { "region": "aws:ap-southeast-1" }` → 배포 뒤 측정(`--label region`)
4. 결과 표를 `docs/decisions.md` 에 붙이고 가장 빠른 설정을 남깁니다.
- 쓰기 측정은 답변을 쓰고 바로 지웁니다. 참여는 1번만 하고, 쓰기는 빈도 제한(분당 30회) 안에 들도록 기본 10회입니다.
- Neon 이 멈춰 있으면 첫 요청이 느리므로 스크립트가 3번 데운 뒤 잽니다.

## 로컬에서 운영과 같은 구조로 돌려 보기
```sh
pnpm --filter @ourkit/worker build:web     # 운영용 화면 빌드
pnpm --filter @ourkit/worker dev           # wrangler dev, DB 는 docker Postgres(ourkit)
pnpm --filter @ourkit/web e2e:worker       # 같은 구조로 Playwright(ourkit_e2e DB)
```
- `wrangler dev` 의 vars 는 운영 값이라 로컬에서는 `--var NODE_ENV:development --var API_ORIGIN:http://localhost:8787 --var WEB_ORIGIN:http://localhost:8787` 처럼 덮어씁니다. 개발용 로그인은 `--var DEV_LOGIN:1` 과 화면 빌드 `VITE_DEV_LOGIN=1` 이 함께 있어야 보입니다.
- Node 로 돌리는 기존 방식(`pnpm dev`, `apps/api/src/server.ts`)도 그대로 씁니다. 같은 앱(`createApp`)을 Node 어댑터로 띄웁니다.
