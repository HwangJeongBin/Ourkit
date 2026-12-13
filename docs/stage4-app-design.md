# 다음 단계 설계: 네이티브 앱 + ⑪ 알림

> 상태: **승인(2026-12-07)**. Capacitor, iOS는 Codemagic 클라우드 빌드(Mac 없음, 아이폰 있음), 회원 탈퇴·신고 포함, 첫 알림은 새 기록·새 멤버.
> 전제(2026-12-07 사용자 결정): 베타는 앱까지 모두 만든 뒤에 합니다.

## 1. 앱 기술: Capacitor 추천

| | Capacitor (추천) | Expo(React Native) |
|---|---|---|
| 지금 웹 화면 | **그대로 씀** (React+Vite 빌드를 앱에 넣음) | 모든 화면을 RN으로 다시 만듦 |
| HTML 미니앱 | 지금처럼 sandbox iframe 그대로 | WebView 안에서 다시 연결해야 함 |
| Windows에서 개발 | Android는 Android Studio로 바로. iOS는 클라우드 Mac 빌드 | Android·iOS 모두 EAS 클라우드 빌드(무료: 한 달 30번, iOS 15번) |
| 서버 재사용 | 같음(`/v1`, Bearer) | 같음 |
| 약점 | "웹을 감싼 앱"으로 보여 iOS 심사 4.2(최소 기능)에 걸릴 수 있음 → 알림·공유 시트·햅틱·로컬 번들로 보완 | 1인 개발로는 화면 두 벌 유지가 큼 |

- 1인 개발이고 화면이 이미 웹에 다 있어서 Capacitor가 훨씬 빠릅니다. 웹을 고치면 앱도 함께 고쳐집니다.
- iOS 빌드는 Mac이 필요합니다. Mac이 없으면 **Codemagic 무료 500분/월(macOS)** 로 빌드해 TestFlight에 올립니다.
- 앱은 웹 파일을 앱 안에 넣어 실행합니다(원격 주소를 그냥 띄우지 않음, 심사·오프라인 대비).

## 2. 앱에서 달라지는 것

- **인증**: 앱 화면의 출처가 `capacitor://localhost`(iOS)·`https://localhost`(Android)라 쿠키를 못 씁니다. 0단계에서 만든 **Bearer 토큰**을 쓰고, 토큰은 기기의 안전한 저장소(Keychain/Keystore)에 둡니다.
- **허용 출처**: API의 CORS·Origin 확인에 위 두 출처를 더합니다(앱 빌드에서만 오는 출처).
- **실시간 연결**: 브라우저 WebSocket은 헤더를 못 붙여서, 앱은 `POST …/live-ticket`으로 **60초 1회용 표**를 받아 `?ticket=`으로 붙습니다. 표는 해시로만 저장하고 한 번 쓰면 버립니다.
- **HTML 실행 칸**: 실행 칸 주소는 서버(`/run/h/…`)를 그대로 쓰고, 부모가 앱 화면이어도 postMessage 다리는 그대로입니다(지금도 targetOrigin `"*"` + 창 확인). 실제 기기에서 확인합니다.
- **카카오 로그인**: 시스템 브라우저로 지금의 카카오 로그인을 열고 → 서버 콜백이 `ourkit://auth?ticket=…`(60초 1회용)으로 앱을 부르고 → 앱이 표를 Bearer 토큰으로 바꿉니다. 카카오 네이티브 SDK 플러그인은 쓰지 않습니다(관리 안 된 커뮤니티 플러그인 위험).
- **Apple 로그인(iOS 필수)**: 카카오 같은 외부 로그인이 있으면 App Store 심사 4.8에 따라 Apple 로그인을 함께 둬야 합니다. 서버가 Apple 공개키로 토큰을 확인합니다. `auth_identities`에 provider만 늘면 됩니다.
- **스토어 필수 항목**(기획서엔 "제안만"이었지만 심사에 필요): 앱 안 **회원 탈퇴**(Apple 5.1.1(v)), 공개 링크 앱의 **신고**(Apple 1.2). 승인해 주시면 이번 단계에 넣습니다.

## 3. ⑪ 알림

- 보내는 길: **FCM HTTP v1(무료)** 하나로 Android·iOS 모두 보냅니다(iOS는 APNs 키를 Firebase에 등록). Worker가 서비스 계정 키로 토큰을 직접 서명해 받습니다(외부 라이브러리 없이 WebCrypto).
- 기기 등록: `push_devices`(user_id, 토큰 해시·암호, platform, 마지막 사용) — **DB 마이그레이션**(사용자가 직접 실행). 로그아웃·탈퇴·토큰 무효 응답이면 지웁니다.
- 보낼 알림(첫 버전, 공간 멤버만, 링크 참여자는 없음)
  - 내 공간 앱에 새 기록: "민지님이 '우리 버킷리스트'에 새 기록을 남겼어요" — **기록 내용은 넣지 않음**(알림 문구는 Google·Apple 서버를 거침). 같은 앱은 10분에 한 번으로 묶음.
  - (2026-12-10 변경) 기록 수정·직접 만든 앱의 함께 쓰는 칸 저장도 알림: "민지님이 '우리 투표'를 업데이트했어요". 점수 등록은 새 기록으로. 삭제·나만 보는 칸은 알리지 않음. 10분 묶음은 추가·수정 합쳐서.
  - 새 멤버 합류.
- 설정: 공간별·앱별 끄기, 앱 처음 켤 때 권한을 바로 묻지 않고 공간에 들어간 뒤 묻습니다.
- 비용: FCM 무료. Workers 무료 플랜의 요청당 외부 호출 한도 안(공간 최대 10명).
- 제안만: HTML 앱이 직접 알림 보내기(`ourkit.notify`), 잠긴 내용 열림·기념일 당일 알림(예약 실행 필요).

## 4. 링크가 앱으로 열리기

- 초대(`/i/…`)·공유(`/l/…`)·앱(`/a/…`) 주소를 설치된 앱이 열려면 유니버설 링크·앱 링크가 필요하고, **자체 도메인**에 `/.well-known/apple-app-site-association`·`assetlinks.json`을 둬야 합니다. 앱이 없으면 지금처럼 웹으로 열립니다.
- 결정(2026-12-04)대로 도메인은 네이티브 앱 전에 삽니다(.com 약 $11/년).
- 4-4 Android(2026-12-13): `ourkit.app`(첫해 $4.99)의 `/.well-known/assetlinks.json` 에 지금 APK 서명(Android Studio 디버그 키) 지문을 둠. AndroidManifest 의 `autoVerify` intent-filter 가 `/i/`·`/l/`·`/a/` 를 받고, 앱은 `appUrlOpen` 에서 같은 경로로 이동(`parseAppLink`). Play 출시(4-6) 때 Play 앱 서명 키 지문을 더해야 함. iOS 의 apple-app-site-association 은 Apple 팀 ID가 필요해 4-5에서.

## 5. 구현 순서 (단계마다 보고, 커밋은 작게)

| 단계 | 내용 | 비용 | 테스트 |
|---|---|---|---|
| 4-1 준비 | 회원 탈퇴, 신고(승인 시), 앱용 허용 출처, 실시간 1회용 표 | 무료 | 탈퇴 뒤 모든 경로 401·데이터 처리, 표 재사용·만료·다른 앱 거부(cookie·bearer) |
| 4-2 Android 껍데기 | `apps/mobile`(Capacitor), Bearer 저장, 카카오 로그인 복귀, 공유 시트 | 무료(에뮬레이터·휴대폰 USB) | 로그인 표 1회용·만료, 앱에서 전체 흐름 |
| 4-3 알림 | FCM, 기기 등록, 새 기록·새 멤버, 설정 | 무료(Firebase) | 다른 공간 사람에게 안 감, 끈 사람에게 안 감, 내용 없음 |
| 4-4 도메인·링크 ✅ | 도메인 연결, 앱 링크(Android), 직접 만든 앱 공개 | 도메인 $4.99(첫해) | 링크로 앱 열림·앱 없으면 웹 |
| 4-5 iOS | Apple 로그인, Codemagic 빌드 → TestFlight | Apple 개발자 $99/년 | 아이폰 실제 기기 |
| 4-6 스토어 준비 (진행 중) | 아이콘·스크린샷·개인정보처리방침·심사 정보, Play 내부 테스트 | Google Play $25(1회, 이미 있음) | 사용자 확인 |

돈이 드는 단계(4-4·4-5·4-6)는 시작 전에 다시 여쭙고, 결제·가입은 직접 하십니다. 순서는 4-6(Android)을 4-5(iOS)보다 먼저 합니다(Play 계정이 이미 있음).

### 4-6 진행(2026-12-13)

- 업로드 키: `C:\Users\user\.ourkit-keys\`(저장소 밖)의 `ourkit-upload.jks` 와 `keystore.properties`. `build.gradle` 이 이 파일(또는 `OURKIT_KEYSTORE_PROPS`)이 있을 때만 release 에 서명. 지문 SHA-256 `70:26:…:FC:68` 을 assetlinks 에 더함.
- 아이콘·시작 화면·스토어 그림: `pnpm --filter @ourkit/web run app:icons`(Fluent Emoji 바구니 🧺, 코랄 바탕). 스크린샷은 `STORE_SHOTS=1 npx playwright test store-shots`.
- 개인정보처리방침 `/privacy`(로그인 없이), 계정 삭제 안내 `/privacy#delete`. 지운 것은 30일 뒤 매일 예약 작업이 실제로 지움.
- AAB: `cd apps/mobile/android && ./gradlew bundleRelease` → `app/build/outputs/bundle/release/app-release.aab`.
- 등록 문구·양식 답변: `apps/mobile/store/listing.md`.
- 공개 연락처 `ourkit.app@gmail.com`(`OPERATOR_EMAIL`).
- 심사용 로그인: 로그인 화면의 🧺 를 5번 누르면 코드 칸. 코드는 비밀 값 `REVIEW_LOGIN_CODE`(사본은 `~/.ourkit-keys/review-login.txt`), 계정은 '스토어 심사' 하나.
- 남은 일: Play 앱 서명 키 지문을 assetlinks 에 더하기.

## 6. 정한 것 (2026-12-07)

1. 앱 기술: Capacitor
2. Mac 없음·아이폰 있음 → iOS는 Codemagic으로 빌드해 TestFlight로 아이폰에 설치
3. 회원 탈퇴·신고: 이번 단계(4-1)에 넣음
4. 첫 알림: 새 기록, 새 멤버
