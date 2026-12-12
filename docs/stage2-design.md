# 2단계 설계: AI로 만든 HTML을 Ourkit 앱으로

> 상태: 설계 초안(2026-12-05). 구현은 사용자 승인 뒤 시작합니다.
> 관련 결정: `docs/decisions.md`의 `[2단계]` 줄들.

## 1. 목표와 범위

비전공자가 무료 ChatGPT·Claude로 만든 HTML 한 파일을 붙여 넣거나 올리면, Ourkit 공간 안에서 앱으로 실행됩니다. 저장·함께 쓰기·순위 같은 백엔드는 Ourkit이 맡습니다.

| 구분 | 범위 |
|---|---|
| **2단계 첫 버전** | ① 나만의 저장 ② 함께 쓰는 기록 ③ 점수·순위 ④ 참여자 이름 ⑦ 비밀 정답 확인 ⑧ 잠긴 내용(날짜·정답) ⑨ 깜짝 숨김 ⑩ 공정한 뽑기·마니또, 기본 템플릿 8개, 우리 프롬프트 없이 만든 HTML(localStorage) 지원 |
| 2단계 후반 | ⑤ 사진(무료 Workers KV로 시작, 11장), 템플릿 "기념일 D-day + 추억 타임라인" |
| 다음 단계 | ⑫ 실시간 방(Durable Objects, `docs/stage3-realtime-design.md`), ⑪ 알림(네이티브 앱) |

첫 버전에서는 HTML 앱을 **그룹 공간 안에서만** 씁니다. 링크 공개는 앱 실행용 별도 도메인을 산 뒤에 엽니다(결정 2026-12-05). 예외는 6장에서 설명합니다.

## 2. 사용자 흐름

1. **앱 만들기 → "AI로 만들기"**: 만들고 싶은 앱을 한 줄로 적고(선택), **[프롬프트 복사]** 를 누릅니다. 이어서 [ChatGPT 열기] / [Claude 열기]를 누릅니다.
2. AI에게 프롬프트를 붙여 넣으면, AI가 HTML 코드 한 덩어리를 줍니다.
3. Ourkit에 돌아와 **코드 붙여넣기** 또는 **파일 올리기**를 합니다.
4. **올리기 전 검사**를 보여 줍니다. 결과는 사람 말로 짧게 씁니다.
   - 크기(1MB 이하)
   - 비밀 정답 블록이 있으면: "비밀 정답 3개를 따로 보관했어요"
   - localStorage를 쓰면: "나만 보는 앱이에요. 내가 적은 내용은 나에게만 보이고, 함께 쓰는 사람들과 나눠 보지 못해요" + "고쳐 달라는 글 복사"
   - 허용하지 않은 외부 통신이 있으면: "인터넷에서 정보를 가져오거나 보내는 부분은 동작하지 않아요"
5. **미리보기** 후 **공간에 올리기**를 누릅니다.
6. 실행 중 오류가 나면 상단에 **"문제가 생겼어요 [AI에게 보낼 문장 복사]"** 가 뜹니다. 복사되는 문장은 "이 HTML에서 이런 오류가 났어. 고친 전체 코드를 다시 줘: (오류 내용)"입니다.
7. 다시 올리면 덮어씁니다. 직전 3개 버전으로 되돌릴 수 있습니다.

## 3. 실행 구조

```
부모 화면  /a/{appId}   (Ourkit 화면, 로그인 쿠키 있음)
  └─ <iframe sandbox="allow-scripts allow-forms allow-modals"
             src="/run/h/{runTicket}">      ← allow-same-origin 없음 = 출처 없음("null")
        사용자 HTML + 맨 앞에 끼워 넣은 Ourkit 연결 코드
        ⇅ postMessage (연결 다리)
     부모가 요청을 받아 지금 로그인한 사람 권한으로 /v1 API 호출
```

### 3.1 실행 표(run ticket)
- 부모가 `POST /v1/apps/:appId/run` 을 호출해 실행 표를 받습니다. 표에는 `appId`, `versionId`, 보는 사람(principal), 만료(10분)가 들어 있고, 서버가 HMAC으로 서명합니다. DB에는 저장하지 않습니다.
- iframe은 `/run/h/{runTicket}` 을 엽니다. 쿠키에 기대지 않으므로 링크 참여자와 앱 WebView에서도 같은 방식으로 동작합니다.
- 표가 주는 권한은 "그 버전의 HTML 읽기"와 "내 기기 저장 첫 내용 받기"뿐입니다. 데이터 읽기·쓰기는 모두 연결 다리를 거칩니다.
- AI 앱이 `location.reload()`로 다시 시작하는 경우가 많습니다. 그래서 표는 1회용이 아니라 10분 동안 여러 번 쓸 수 있습니다. 만료되면 부모가 새 표로 다시 엽니다.

### 3.2 응답 헤더(Worker, `/run/*`는 이미 Worker를 먼저 거침)
```
Content-Security-Policy:
  sandbox allow-scripts allow-forms allow-modals;      ← 주소를 직접 열어도 격리됨
  default-src 'none';
  script-src 'unsafe-inline' 'unsafe-eval' {CDN 허용 목록};
  style-src  'unsafe-inline' {CDN 허용 목록} https://fonts.googleapis.com;
  font-src   data: {CDN 허용 목록} https://fonts.gstatic.com;
  img-src    data: blob: {아래 결정};
  media-src  data: blob:;
  connect-src 'none';  form-action 'none';  frame-src 'none';  base-uri 'none';
X-Content-Type-Options: nosniff
Referrer-Policy: no-referrer
Cache-Control: private, no-store
```
- **CDN 허용 목록(첫 버전):** `cdn.tailwindcss.com`, `cdn.jsdelivr.net`, `unpkg.com`, `cdnjs.cloudflare.com`. 실제 AI 결과물을 보고 늘리거나 줄입니다.
- CSP를 HTML 안의 `<meta>`가 아니라 **응답 헤더**로 겁니다. 그래야 사용자 코드가 풀 수 없습니다.
- **열린 질문: `img-src`.**
  - 외부 이미지 주소(예: Unsplash)를 막으면 AI가 만든 앱의 그림이 깨집니다.
  - 허용하면 이미지 주소에 데이터를 실어 밖으로 내보낼 수 있습니다.
  - 추천: 첫 버전(그룹 공간 전용)은 `https:`를 허용합니다. 링크 공개를 열 때 다시 판단합니다.

### 3.3 끼워 넣는 연결 코드
Worker가 HTML을 내보낼 때 `<head>` 맨 앞에 인라인 `<script>` 하나를 넣습니다. 사용자 스크립트보다 먼저 실행되며, 하는 일은 다음과 같습니다.
1. `window.ourkit` 연결 다리(4장)를 만듭니다.
2. `localStorage` / `sessionStorage` 대체품을 끼워 넣습니다(3.4).
3. `window.onerror`, `unhandledrejection`, `console.error`를 부모에게 전달합니다. 오류 복사 버튼에 씁니다.
4. 화면 높이와 안전 영역 등 휴대폰 화면 기본값을 맞춥니다.

### 3.4 우리 프롬프트 없이 만든 HTML(localStorage)
- 격리 칸에서는 `localStorage`에 접근하는 순간 오류가 납니다. 그래서 `window.localStorage`를 같은 모양의 대체품으로 바꿔 끼웁니다.
- **첫 내용:** `localStorage.getItem`은 동기 함수라서 기다릴 수 없습니다. 그래서 Worker가 HTML을 내보낼 때 보는 사람의 저장 내용을 연결 코드 안에 JSON으로 함께 넣습니다. 이 내용은 실행 표의 principal 것만 넣습니다.
- **쓰기:** 메모리에 바로 반영합니다. 0.5초 동안 모았다가 연결 다리로 한꺼번에 보냅니다(`kv` 범위 `local`, 사람마다 하나). 페이지를 닫을 때(`pagehide`)도 보냅니다.
- **한도:** 사람·앱마다 256KB입니다. 넘으면 브라우저와 똑같이 `QuotaExceededError`를 냅니다.
- 같은 사람이 기기 두 대에서 동시에 쓰면 나중에 쓴 쪽이 이깁니다. 같은 사람끼리의 일이라 허용합니다.
- `sessionStorage`는 메모리에만 둡니다. `indexedDB`와 `document.cookie`는 막힌 그대로 둡니다. AI 결과물에서 드물기 때문입니다.
- **위험:** 브라우저가 `window.localStorage` 덮어쓰기를 허용하는지는 기기마다 직접 확인해야 합니다. 그래서 구현 2-0 단계의 첫 작업으로 확인합니다.

## 4. 연결 코드 사용법(`window.ourkit`)

모든 함수는 Promise를 돌려줍니다. 공간이나 앱을 고르는 인자는 없습니다. 어느 앱의 누구인지는 부모가 정하고, HTML은 바꿀 수 없습니다.

```js
await ourkit.ready();                  // { me: { name, canEdit }, app: { title } }
await ourkit.members();                // [{ name, isMe }]  참여자 이름

// ① 나만의 저장
await ourkit.me.get("diary");          // 없으면 null
await ourkit.me.set("diary", { ... }); // JSON, 32KB

// 앱 공용 값(만든 사람만 쓰기, 모두 읽기)
await ourkit.shared.get("settings");

// ② 함께 쓰는 기록
const votes = ourkit.collection("votes");
await votes.add({ choice: "A" });      // 8KB
await votes.list();                    // [{ id, data, author: { name, isMe }, createdAt }]
await votes.update(id, { ... });       // 내가 쓴 것만
await votes.remove(id);                // 내가 쓴 것만
const stop = votes.watch(list => render(list));   // 10초마다 + 화면 돌아올 때 다시 불러옴

// ③ 점수·순위 (사람마다 최고 점수만 남김)
await ourkit.scores("reaction").submit(312, { lowerIsBetter: true });
await ourkit.scores("reaction").top(10);          // [{ rank, name, score, isMe }]

// ⑦ 비밀 정답 확인 (정답은 HTML에 없음)
await ourkit.secret.check("q1", "제주도");        // { correct: true }

// ⑧ 잠긴 내용
await ourkit.locked.open("letter");    // { open: true, content } | { open: false, until | needs: "q3" }

// ⑩ 공정한 뽑기·마니또 (서버가 한 번 뽑고 고정)
await ourkit.draw.manitto("round1");   // { giveTo: "하니" }  내 결과만
await ourkit.draw.pick("lunch", ["짜장", "짬뽕"], 1);   // 모두 같은 결과

// ⑤ 사진 (공간 멤버만, 11장)
const { id } = await ourkit.photo.add(file);   // <input type="file"> 의 File. 휴대폰에서 줄여 올림
img.src = await ourkit.photo.url(id);           // 화면에 넣을 주소(blob:)
await ourkit.photo.list();                      // [{ id, author: { name, isMe }, createdAt }]
await ourkit.photo.remove(id);                  // 올린 사람·앱 만든 사람만
```

- **⑨ 깜짝 숨김은 HTML이 아니라 Ourkit 앱 설정**에서 정합니다. 앱 설정에서 주인공 멤버와 공개 시각을 정하면, 주인공은 그 시각 전까지 앱을 열 수 없습니다. 앱 목록에는 "🎁 3일 뒤 열려요"로 보이고, 연결 다리와 API 모두 404를 돌려줍니다. 나머지 멤버는 평소처럼 씁니다. 롤링페이퍼, 생일 이벤트, 타임캡슐에 씁니다.
- **⑦⑧ 비밀 블록:** 프롬프트로 AI에게 정답과 잠긴 내용을 아래 블록에 따로 적게 합니다. Ourkit은 올릴 때 이 블록을 **떼어 내** `private_config`에 보관하고, 실행되는 HTML에서는 지웁니다.
  ```html
  <script type="application/ourkit-secrets">
  { "answers": { "q1": ["제주도", "제주"] },
    "locked":  { "letter": { "content": "...", "openAt": "2027-05-01", "or": "q3" } } }
  </script>
  ```
  만든 사람과 편집자는 Ourkit 화면에서 정답을 보고 고칠 수 있습니다. 정답 비교는 공백·대소문자를 무시하고 여러 정답을 허용합니다. 정답을 마구 넣어 보는 것을 막기 위해 사람·키마다 분당 10회로 제한합니다.

## 5. 데이터 구조 변경

| 대상 | 변경 |
|---|---|
| `EngineId` | `"html"` 추가. HTML 앱용 매니페스트는 하나로 고정: 모든 컬렉션은 멤버 읽기 all·추가·수정/삭제 own, 링크 참여자 읽기 visibility·추가·own |
| `app_html_versions` (새 표) | `id, app_id, space_id, html(bytea, gzip 압축), size, sha256, created_by, created_at`. 앱마다 최신 4개(현재 + 되돌리기 3개)만 남김. `(app_id, space_id)` 복합 FK로 공간 격리 |
| `apps.config` (html) | `{ versionId, source: "template:{id}" \| "user", usesLocalStorage, surprise?: { userId, revealAt }, theme }` |
| `apps.private_config` (html) | `{ answers, locked }` (비밀 블록에서 떼어 낸 것) |
| `app_kv` | `owner_kind`는 그대로 두고, 범위에 `local`(localStorage 대체, 256KB)을 추가 |
| 점수 | 예약 컬렉션 `_scores:{name}`. 서버가 사람마다 최고 점수만 남김 |
| `app_draws` (새 표) | `app_id, space_id, key, kind(manitto\|pick), result jsonb, created_at`. 한 번 뽑으면 고정되고, 만든 사람만 "다시 뽑기" 가능. 마니또는 자기 자신이 나오지 않게 섞음 |

- **용량:** Neon 무료 저장 공간은 0.5GB입니다. HTML은 gzip으로 보통 1/4~1/5로 줄어듭니다. 그래도 공간마다 HTML 총량 20MB로 제한을 둡니다.
- **마이그레이션:** 새 표 2개와 열 추가뿐이고, 기존 데이터는 바꾸지 않습니다. 운영 DB에 적용하기 전에 알려 드립니다(되돌리기 어려운 작업).

## 6. 링크 공개와 템플릿

- **사용자 HTML 앱:** 첫 버전에서는 링크 공개 스위치를 잠가 둡니다("별도 주소 준비 중"). 도메인을 사면 엽니다. 이때 "사용자가 만든 앱" 표시, 신고, 운영자 즉시 끄기를 함께 넣습니다. → 4-4에서 엶(2026-12-13): 링크 화면 표시, 신고(4-1), `mod block`.
- **기본 템플릿(우리가 만든 HTML):** 고치지 않고 쓰면 우리 코드이므로 지금 주소에서도 링크 공개를 허용합니다. 사용자가 HTML을 고쳐 올리는 순간 `source: "user"`가 되고 위 규칙을 따릅니다.
- **템플릿 8개(첫 버전):** 밸런스 게임 투표, 마니또, 여행 준비물·정산, 추억 퀴즈(가로세로 포함), 집안일 당번표, 가족 여행 일정, 생일·기념일 깜짝 롤링페이퍼, 타임캡슐 편지.
  - 2단계 후반: 기념일 D-day + 추억 타임라인(사진 필요).
  - 기존 엔진 템플릿 6개는 그대로 둡니다.

## 7. 프롬프트 초안(사용자가 복사해 AI에 붙여 넣는 글)

```
너는 휴대폰에서 쓰는 작은 웹앱을 만드는 개발자야. 아래 규칙을 지켜서 만들어 줘.

[만들 앱] {사용자가 적은 설명}

[규칙]
1. 결과는 HTML 파일 하나. 설명 없이 코드 블록 하나로, 처음부터 끝까지 전부 줘. 내가 복사해서 붙여 넣을 거야.
2. 휴대폰 세로 화면 기준, 글자는 한국어, 버튼은 크게.
3. 외부 라이브러리는 cdn.tailwindcss.com, cdn.jsdelivr.net, unpkg.com, cdnjs.cloudflare.com 에서만 불러와.
   fetch·XMLHttpRequest·localStorage·외부 API는 쓰지 마.
4. 저장과 친구들과 함께 쓰는 기능은 window.ourkit 으로만 해. 모든 함수는 await 해야 해.
   - await ourkit.ready() → { me: { name, canEdit } }
   - ourkit.me.get(key) / ourkit.me.set(key, 값)            : 나만 보는 저장
   - ourkit.collection(이름).add(데이터) / .list() / .update(id, 데이터) / .remove(id)
       list 결과: [{ id, data, author: { name, isMe } }]     : 함께 쓰는 기록
   - ourkit.collection(이름).watch(목록 => 화면 다시 그리기)  : 새 기록 자동 반영
   - ourkit.scores(이름).submit(점수) / .top(10)             : 순위
       top 결과: [{ rank, name, score, isMe }]. 시간처럼 작을수록 좋은 점수는 submit(점수, { lowerIsBetter: true })
   - ourkit.secret.check(키, 답) → { correct }               : 정답 확인
   - ourkit.locked.open(키) → { open, content }              : 날짜·정답으로 잠긴 내용
   - ourkit.draw.manitto(키) → { giveTo } / ourkit.draw.pick(키, 후보들, 개수)
5. 정답이나 숨길 내용은 HTML 본문·스크립트에 절대 쓰지 말고, 맨 끝에 아래 형식으로만 적어.
   <script type="application/ourkit-secrets">{ "answers": { "q1": ["답"] }, "locked": { ... } }</script>
6. window.ourkit 이 없으면(미리보기) 화면 위에 "Ourkit에 올리면 저장돼요"를 띄우고 임시로 메모리에서 동작하게 해.
```

- **오류 고치기 문장(자동 생성):** "이 앱에서 아래 오류가 났어. 규칙은 그대로 지키고, 고친 HTML 전체를 코드 블록 하나로 다시 줘. 오류: …"
- 무료 모델이 지키기 쉽도록 짧게 유지합니다. 검증(9장)을 하면서 문구를 다듬습니다.

## 8. 구현 순서(단계마다 멈추고 보고, 커밋은 작게)

| 단계 | 내용 | 테스트 |
|---|---|---|
| 2-0 확인 실험 | sandbox iframe + 헤더 CSP + localStorage 덮어쓰기를 iOS Safari, 안드로이드 Chrome, 카카오톡 인앱 브라우저에서 확인. 운영에 임시 실험 페이지를 올리고 휴대폰으로 확인 부탁 | 기기별 결과표 |
| 2-1 저장 | `html` 엔진, 버전 표, 올리기·되돌리기 API, 비밀 블록 떼어 내기 | 권한(만든 사람만 수정), 공간 격리, 크기 제한, 비밀이 응답·HTML에 없음 |
| 2-2 실행 | 실행 표, `/run/h` 응답과 CSP 헤더, 연결 코드 끼워 넣기, iframe 화면, 오류 전달 | 표 위조·만료·다른 앱 표 → 404, 헤더 검사, 직접 열어도 sandbox |
| 2-3 연결 다리 | ① ② ③ ④ + localStorage 대체 | 부모는 자기 iframe 메시지만 받음, 허용 함수만, principal은 바꿀 수 없음, 첫 내용은 본인 것만 |
| 2-4 비밀 | ⑦ ⑧ | 정답·잠긴 내용 조건 전 비노출, 시도 횟수 제한 |
| 2-5 이벤트 | ⑨ 깜짝 숨김, ⑩ 뽑기·마니또 | 주인공은 모든 경로에서 차단, 마니또 결과는 본인 것만, 자기 자신 안 나옴, 결과 고정 |
| 2-6 화면 | AI로 만들기 흐름, 올리기 전 검사, 버전 되돌리기, 오류 복사 | Playwright: 붙여넣기 → 실행 → 저장 → 다른 멤버에게 보임 |
| 2-7 템플릿 | 템플릿 8개(HTML + 연결 코드) | 템플릿마다 스모크 테스트, 360px 가로 넘침 없음 |
| 2-8 검증 | 아래 9장 | 사용자 확인 — 통과(2026-12-07) |

권한·격리 코드는 같은 커밋에 테스트를 함께 넣습니다(작업 규칙).

## 9. 검증 계획

**검증 앱 4개**를 무료 ChatGPT와 무료 Claude에서 각각, 휴대폰으로 만듭니다.
1. 밸런스 게임 투표
2. 반응속도 미니게임 점수판
3. 커플 추억 퀴즈(비밀 정답)
4. 우리 프롬프트 없이 만든 할 일 앱

확인 항목은 저장, 다른 멤버에게 보임, (템플릿은) 링크 참여, 오류 고치기입니다. 앱마다 몇 번 만에 성공했는지 기록합니다. 성공 기준은 대부분 프롬프트 한 번, 많아야 고치기 한 번입니다.

### 사용자 확인 목록(구현 뒤 직접 확인)
- [x] **우리 프롬프트 없이 만든 HTML(localStorage) 동작 — 사용자 요청(2026-12-05)** — 휴대폰 확인 통과(2026-12-07)
  - [x] 무료 ChatGPT에 "할 일 앱 HTML 만들어 줘"만 입력해 받은 코드를 올리면 실행된다
  - [x] 할 일을 추가하고 새로고침해도 남아 있다
  - [x] 다른 기기에서 같은 카카오 계정으로 열어도 남아 있다
  - [x] 다른 멤버가 열면 자기만의 빈 목록이 보인다(내 할 일이 보이지 않는다)
  - [x] "나만 보는 앱이에요…" 안내와 "고쳐 달라는 글 복사" 버튼이 보인다
- [x] 2-0 확인 실험: 아이폰 Safari / 안드로이드 Chrome / 카카오톡 인앱(안드로이드)에서 22개 모두 통과(2026-12-05)
- [ ] 아이폰 카카오톡 인앱에서 실험 페이지 통과, alert 표시
- [x] 검증 앱 4개 × ChatGPT·Claude 성공 횟수 기록 — 모두 통과, 횟수는 따로 받지 않음(2026-12-07, `docs/stage2-verification.md`)

## 10. 비용
- 첫 버전에는 새로 드는 돈이 없습니다(Workers·Neon 무료 한도 안). Neon 저장 공간은 지켜봅니다.
- 돈이 드는 시점(그때 다시 알림):
  - 사용자 HTML 링크 공개를 열기 전 도메인 구매(연 1.5~2만 원 예상)
  - 사진: 첫 버전은 Workers KV 무료 한도 안(11장). 사진이 많아져 KV 한도(저장 1GB, 쓰기 하루 1,000회)에 다가가면 R2로 옮기며, 그때 카드 등록·비용을 다시 알림

## 11. 2단계 후반: 사진(⑤)

**저장소: Workers KV(무료)로 시작합니다.** R2는 카드 등록이 필요해 보여서 미뤘습니다(결정 2026-12-07). 코드는 `PhotoStore`(put·get·delete) 뒤에 숨겨 두어, 나중에 R2로 바꿀 때 이 부분만 갈아 끼웁니다.
- Worker: KV 바인딩 `PHOTOS`. 키는 `photo/{spaceId}/{appId}/{photoId}`, 메타데이터에 이미지 종류.
- Node(개발·테스트·e2e): 메모리 저장소. 서버를 다시 띄우면 사라집니다.
- KV 무료 한도: 저장 1GB, 쓰기(올리기·지우기) 하루 1,000회, 읽기 하루 100,000회, 카드 없음. 쓰기 한도를 넘기면 "오늘은 사진을 더 올릴 수 없어요"로 알립니다.

**사진 정보는 DB 마이그레이션 없이** 예약 컬렉션 `_photos`(`app_records`)에 둡니다. 점수판(`_scores:`)과 같은 방식입니다. 기록 id가 사진 id이고, 내용은 `{ type, size }`입니다. `_`로 시작하는 이름은 `collection()`으로 읽거나 쓸 수 없습니다.

**올리기 흐름**
1. HTML 앱이 `<input type="file" accept="image/*">`의 File을 `ourkit.photo.add(file)`로 넘깁니다(postMessage로 부모에게).
2. 부모(Ourkit 화면)가 긴 변 1600px, JPEG로 줄입니다(보통 200~400KB). 사진 방향(EXIF)은 그릴 때 반영하고, 위치 같은 EXIF 정보는 다시 그리면서 빠집니다.
3. 부모가 `POST /v1/apps/:appId/data/photos`(본문은 이미지 그대로)로 올립니다. 서버는 종류(JPEG·PNG·WebP)를 첫 바이트로 다시 확인하고, 1MB를 넘으면 거절합니다.

**보여 주기:** `ourkit.photo.url(id)`를 부르면 부모가 `GET /v1/apps/:appId/data/photos/:id`로 받아 iframe에 바이트를 넘기고, iframe 안에서 `blob:` 주소를 만들어 돌려줍니다. 실행 칸은 출처가 없어 쿠키가 가지 않고, `img-src https:`를 나중에 닫더라도 그대로 동작합니다. 같은 사진은 한 번만 받습니다(iframe 안 캐시, 브라우저 캐시 하루).

**권한과 한도**
| 동작 | 누가 |
|---|---|
| 올리기·보기·목록 | 그 앱이 있는 공간의 멤버(링크 참여자는 403, 첫 버전은 그룹 공간 전용) |
| 지우기 | 올린 사람, 앱 만든 사람 |
- HTML 앱만(다른 엔진은 404). 다른 공간·다른 앱의 사진 id는 404. 항상 `app_id`와 `space_id`를 함께 조건으로 겁니다.
- 한도: 사진 하나 1MB, 공간마다 200장, 사람마다 분당 10장(`photoUpload` 빈도 제한).
- 앱을 지우면 그 앱의 사진도 저장소에서 지웁니다.
- 부적절한 사진: 첫 버전은 초대한 사람끼리만 보므로 따로 검사하지 않습니다. 링크 공개로 넓힐 때 신고·숨기기와 함께 다시 정합니다.

**템플릿 "기념일 D-day + 추억 타임라인":** 기념일(시작일)을 정하면 D+일수와 다가오는 100일·주년 D-day를 보여 주고, 멤버가 날짜·글·사진 한 장으로 추억을 남기면 날짜순 타임라인으로 보입니다. 기념일은 `shared`, 추억은 `collection("memories")`에 `{ date, text, photoId }`로 둡니다. 링크 공개는 사진이 그룹 전용이라 끕니다.
