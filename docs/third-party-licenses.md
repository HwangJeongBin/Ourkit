# 서드파티 라이선스

Ourkit이 쓰는 외부 코드·글꼴·아이콘과 라이선스입니다. 모두 상업적 사용이 허용됩니다.
MIT·Apache-2.0·OFL은 저작권 고지를 함께 배포해야 하므로, 앱 안에 고지 화면을 만들 때(출시 전 후보) 이 목록을 기준으로 합니다.
버전은 2026-12-04 기준 `pnpm-lock.yaml`에 고정된 값입니다.

## 화면에 보이는 리소스 (웹 번들에 포함)

| 이름 | 버전 | 라이선스 | 출처 | 쓰는 곳 |
|---|---|---|---|---|
| Pretendard | 1.3.9 | SIL OFL 1.1, © 2021 Kil Hyung-jin | https://github.com/orioncactus/pretendard | 본문 글꼴(가변, 다이나믹 서브셋) |
| Jua (@fontsource/jua) | 5.1.1 | SIL OFL 1.1, © The Jua Project Authors | https://github.com/google/fonts/tree/main/ofl/jua · https://fontsource.org/fonts/jua | 제목·템플릿 이름 글꼴 |
| Phosphor Icons (@phosphor-icons/react) | 2.1.7 | MIT, © 2020 Phosphor Icons | https://github.com/phosphor-icons/react | 아이콘 |
| Fluent Emoji Flat (@iconify-json/fluent-emoji-flat) | 1.2.6 | MIT, © Microsoft Corporation | https://github.com/microsoft/fluentui-emoji · https://github.com/iconify/icon-sets | 공유 미리보기(OG) 이미지의 이모지 그림(`apps/web/public/og/*.png`, 빌드 전에 미리 그림), 휴대폰 앱 아이콘·시작 화면·스토어 그림의 바구니 🧺(`scripts/app-icons.ts`) |

| Kakao SDK for JavaScript | 2.8.5 | Apache-2.0, © 2017 Kakao Corp. | https://developers.kakao.com/docs/latest/ko/javascript/download · `https://t1.kakaocdn.net/kakao_js_sdk/2.8.5/kakao.min.js` | 카카오톡 공유 버튼. 번들에 넣지 않고 공유 화면에서 카카오 CDN으로 불러옴(SRI 해시 고정). 이용은 카카오 개발자 이용약관을 따름 |

- OFL 글꼴은 글꼴 파일만 따로 판매하는 것 외에는 상업적 이용·번들 배포가 가능합니다. 글꼴 이름을 바꾸거나 고치지 않았습니다.
- 화면의 이모지는 이미지 파일을 넣지 않고 기기(OS)의 이모지 글꼴로 그립니다. 배포하는 이미지(OG)에는 기기 글꼴 대신 Fluent Emoji Flat을 씁니다. OG 이미지의 "Ourkit" 글자는 Jua입니다. Open Peeps·DiceBear는 아직 쓰지 않았고, 도입할 때 이 표에 추가합니다.

## UI 코드

| 이름 | 버전 | 라이선스 | 출처 | 비고 |
|---|---|---|---|---|
| shadcn/ui | (복사해서 고침) | MIT, © 2023 shadcn | https://github.com/shadcn-ui/ui | `apps/web/src/ui/` 의 Button·Input·Card·Switch·AlertDialog를 바탕으로 직접 고쳐 씀(파일 첫 줄에 표기) |
| Radix Primitives (@radix-ui/react-slot·switch·alert-dialog) | 1.1.1 · 1.1.2 · 1.1.4 | MIT, © 2022 WorkOS | https://github.com/radix-ui/primitives | |
| Tailwind CSS | 3.4.17 | MIT, © Tailwind Labs, Inc. | https://github.com/tailwindlabs/tailwindcss | 빌드 도구(결과 CSS에 포함) |
| class-variance-authority | 0.7.1 | Apache-2.0, © Joe Bell | https://github.com/joe-bell/cva | |
| clsx | 2.1.1 | MIT, © Luke Edwards | https://github.com/lukeed/clsx | |
| tailwind-merge | 2.6.0 | MIT, © Dany Castillo | https://github.com/dcastil/tailwind-merge | |
| React · React DOM | 18.3.1 | MIT, © Meta Platforms, Inc. and affiliates | https://github.com/facebook/react | |

## 서버·공용 패키지

| 이름 | 버전 | 라이선스 | 출처 |
|---|---|---|---|
| Hono | 4.13.23 | MIT, © Yusuke Wada | https://github.com/honojs/hono |
| @hono/node-server | 1.19.19 | MIT, © Yusuke Wada | https://github.com/honojs/node-server |
| Drizzle ORM | 0.38.4 | Apache-2.0, © Drizzle Team | https://github.com/drizzle-team/drizzle-orm |
| postgres (postgres.js) | 3.4.10 | Unlicense(퍼블릭 도메인) | https://github.com/porsager/postgres |
| zod | 3.25.76 | MIT, © Colin McDonnell | https://github.com/colinhacks/zod |

## 휴대폰 앱 (apps/mobile, Capacitor — 앱 번들에만 포함)

| 이름 | 버전 | 라이선스 | 출처 |
|---|---|---|---|
| @capacitor/core · @capacitor/android · @capacitor/cli | 8.6.1 | MIT, © 2017-present Drifty Co. | https://github.com/ionic-team/capacitor |
| @capacitor/app | 8.1.2 | MIT, © 2020-present Ionic | https://github.com/ionic-team/capacitor-plugins |
| @capacitor/browser | 8.0.5 | MIT, © 2020-present Ionic | https://github.com/ionic-team/capacitor-plugins |
| @capacitor/share | 8.0.3 | MIT, © 2020-present Ionic | https://github.com/ionic-team/capacitor-plugins |
| @aparajita/capacitor-secure-storage | 8.0.1 | MIT, © 2020-present Aparajita Fishman | https://github.com/aparajita/capacitor-secure-storage |
| @capacitor/push-notifications | 8.1.3 | MIT, © 2020-present Ionic | https://github.com/ionic-team/capacitor-plugins |

Android 프로젝트가 가져오는 AndroidX·Firebase Messaging 등 Google 라이브러리는 Apache-2.0입니다. 앱 안 오픈소스 고지 화면은 스토어 출시(4-6) 전에 만듭니다.

개발 도구(Vite, Vitest, TypeScript, Biome, Playwright, tsx 등)는 배포물에 들어가지 않아 표에서 뺐습니다. 모두 MIT 또는 Apache-2.0입니다.
