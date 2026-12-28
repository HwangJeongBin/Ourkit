# Ourkit

직접 만든 작은 웹앱을 친구나 모임과 공유하는 플랫폼입니다. AI로 만든 HTML을 붙여넣으면 링크 하나로 함께 쓸 수 있고, 데이터는 모임과 사용자별로 저장됩니다.

**서비스:** https://ourkit.app

- 기간과 인원: 2026.12 ~, 1인 개발
- 기술: TypeScript, React, Hono, PostgreSQL, Cloudflare Workers, Durable Objects, Capacitor

## 핵심 과제

다른 사람이 만든 코드를 서비스 안에서 실행해야 합니다. 그대로 실행하면 그 코드가 보는 사람의 로그인 권한으로 API를 호출할 수 있고, 완전히 격리하면 `localStorage`를 쓰는 앱이 멈춥니다. 악용은 막으면서 저장 기능은 그대로 동작하게 만드는 것이 목표였습니다.

## 구조

```mermaid
flowchart LR
  subgraph main["서비스 화면 · ourkit.app"]
    web["React 화면"]
    bridge["메시지 검증과 저장 요청"]
  end
  subgraph run["앱 실행 칸 · 별도 도메인"]
    app["사용자 HTML<br/>sandbox와 CSP로 격리"]
  end
  web -->|iframe으로 실행| app
  app -->|postMessage| bridge
  bridge --> api["Hono API<br/>Cloudflare Workers"]
  api --> db[("PostgreSQL")]
  api --> live["Durable Objects<br/>실시간 변경 알림"]
  live -->|WebSocket| web
```

| 위험 | 막는 방법 | 코드 |
|---|---|---|
| 로그인 권한 도용, 다른 앱의 저장소 접근 | `allow-same-origin`을 뺀 sandbox를 응답 헤더로 적용 | [run.ts](apps/web/server/run.ts) |
| `fetch`와 폼 전송으로 외부 유출 | CSP `connect-src 'none'`, `form-action 'none'` | [run.ts](apps/web/server/run.ts) |
| iframe을 외부 주소로 옮겨 유출 | 서비스 화면의 CSP `frame-src` | [web-csp.ts](apps/web/server/web-csp.ts) |
| 조작한 메시지로 다른 데이터 요청 | 메시지를 보낸 창과 형식을 확인하고, 앱과 사용자는 서비스 화면이 결정 | [bridge.ts](apps/web/src/engines/html/bridge.ts), [messages.ts](apps/web/src/engines/html/messages.ts) |

`localStorage`는 앱 스크립트보다 먼저 실행되는 코드가 대체 객체로 바꿉니다. 그래서 앱 코드를 고치지 않아도 저장됩니다.

## 결과

- 공격 8종을 격리 전후로 5회씩 비교해, 성공한 공격 **7종 → 0종**
- 측정 방법과 전체 결과: [docs/isolation-comparison.md](docs/isolation-comparison.md)

**남은 한계:** AI가 만든 앱의 사진이 깨지지 않도록 외부 이미지를 허용하고 있어, 이미지 주소로 입력 내용이 유출될 수 있습니다. 허용할 이미지 사이트를 제한하는 것이 다음 과제입니다.

## 폴더 구성

| 폴더 | 내용 |
|---|---|
| `apps/web` | 화면과 앱 실행 칸 |
| `apps/api` | API와 DB |
| `apps/worker` | Cloudflare Workers 배포 |
| `apps/mobile` | Android 앱 |
| `packages` | 공용 스키마, API 클라이언트, 디자인 값 |
| `docs` | 설계 문서와 결정 기록 |

## 로컬 실행

Node.js 22 이상, pnpm 9, Docker가 필요합니다.

```bash
pnpm install
cp apps/api/.env.example apps/api/.env
cp apps/web/.env.example apps/web/.env
pnpm db:up
pnpm db:migrate
pnpm dev
```

http://localhost:5173 에서 개발용 로그인으로 들어갈 수 있습니다.

```bash
pnpm test    # 단위 테스트와 API 테스트
pnpm e2e     # 브라우저 테스트
pnpm --filter @ourkit/web e2e:isolation    # 격리 전후 공격 비교
```
