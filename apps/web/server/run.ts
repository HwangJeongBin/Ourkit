/**
 * HTML 앱 실행 칸(/run/h/{ticket}) 응답. 설계: docs/stage2-design.md 3장.
 * - 격리는 응답 헤더 CSP 의 sandbox 로 겁니다(사용자 HTML 의 <meta> 로는 풀 수 없음).
 *   주소를 iframe 없이 직접 열어도 출처가 없는("null") 격리 칸이 됩니다.
 * - 사용자 HTML 의 <head> 맨 앞에 연결 코드를 끼워 넣어 사용자 스크립트보다 먼저 실행합니다.
 */

import { RUN_SANDBOX } from "@ourkit/schema";

/** 스크립트·스타일·글꼴을 불러올 수 있는 CDN. 실제 AI 결과물을 보며 늘리거나 줄입니다. */
export const RUN_CDN = [
  "https://cdn.tailwindcss.com",
  "https://cdn.jsdelivr.net",
  "https://unpkg.com",
  "https://cdnjs.cloudflare.com",
] as const;

export function runCsp(): string {
  const cdn = RUN_CDN.join(" ");
  return [
    `sandbox ${RUN_SANDBOX}`,
    "default-src 'none'",
    `script-src 'unsafe-inline' 'unsafe-eval' ${cdn}`,
    `style-src 'unsafe-inline' ${cdn} https://fonts.googleapis.com`,
    `font-src data: ${cdn} https://fonts.gstatic.com`,
    // 외부 이미지는 그룹 공간 전용인 첫 버전에서 허용합니다(결정 2026-12-05). 링크 공개 때 다시 판단.
    "img-src data: blob: https:",
    "media-src data: blob:",
    "connect-src 'none'",
    "form-action 'none'",
    "frame-src 'none'",
    "base-uri 'none'",
  ].join("; ");
}

export function runHeaders(): Record<string, string> {
  return {
    "content-type": "text/html; charset=utf-8",
    "content-security-policy": runCsp(),
    "x-content-type-options": "nosniff",
    "referrer-policy": "no-referrer",
    "cache-control": "private, no-store",
    "x-robots-tag": "noindex",
  };
}

/** <script> 안에 넣어도 안전한 JSON(태그 닫기·줄 구분 문자·비ASCII 를 \u 로 바꿈) */
export function scriptJson(value: unknown): string {
  return JSON.stringify(value).replace(
    /[<>&\u2028\u2029\u0080-\uffff]/g,
    (ch) => `\\u${ch.charCodeAt(0).toString(16).padStart(4, "0")}`,
  );
}

export interface RunBoot {
  title: string;
  /** 부모 화면의 출처. 연결 코드는 이 출처로만 메시지를 보냅니다. */
  parentOrigin: string;
}

/**
 * 끼워 넣는 연결 코드(사용자 스크립트보다 먼저 실행). 2-2 에서는 다음을 합니다.
 * 1) localStorage·sessionStorage 를 같은 모양의 메모리 대체품으로 바꿔 끼움(격리 칸에서 원래 것은 오류).
 *    서버 저장과 첫 내용은 2-3 연결 다리에서 붙입니다.
 * 2) 스크립트 오류·처리 안 된 Promise 거절·console.error·불러오기 실패·보안 규칙 차단을 부모에게 전달
 * 3) 화면이 그려지면 부모에게 알림
 * 문자열 안에 백틱과 ${ 를 쓰지 않습니다. 한 줄로 합쳐 넣으므로(사용자 HTML 의 줄 번호 유지)
 * 문장마다 세미콜론을 붙이고 // 주석을 쓰지 않습니다.
 */
export function bootstrapScript(boot: RunBoot): string {
  return `(function () {
"use strict";
var BOOT = ${scriptJson(boot)};
var parentWin = window.parent !== window ? window.parent : null;
function post(m) {
  if (!parentWin) return;
  m.__ourkit = 1;
  try { parentWin.postMessage(m, BOOT.parentOrigin); } catch (e) {}
}
window.__ourkitBoot = { title: BOOT.title };

function makeStorage() {
  var data = new Map();
  var api = {
    getItem: function (k) { k = String(k); return data.has(k) ? data.get(k) : null; },
    setItem: function (k, v) { data.set(String(k), String(v)); },
    removeItem: function (k) { data.delete(String(k)); },
    clear: function () { data.clear(); },
    key: function (i) { var ks = Array.from(data.keys()); return i >= 0 && i < ks.length ? ks[i] : null; }
  };
  return new Proxy(api, {
    get: function (t, p) {
      if (p === "length") return data.size;
      if (p in t) return t[p];
      return typeof p === "string" && data.has(p) ? data.get(p) : undefined;
    },
    set: function (t, p, v) { if (p in t) return false; data.set(String(p), String(v)); return true; },
    deleteProperty: function (t, p) { data.delete(String(p)); return true; },
    has: function (t, p) { return p in t || data.has(String(p)); },
    ownKeys: function () { return Array.from(data.keys()); },
    getOwnPropertyDescriptor: function (t, p) {
      return data.has(String(p)) ? { value: data.get(String(p)), enumerable: true, configurable: true, writable: true } : undefined;
    }
  });
}
function install(name) {
  var s = makeStorage();
  try { Object.defineProperty(window, name, { value: s, configurable: true, enumerable: true, writable: false }); } catch (e) {}
  if (window[name] !== s) {
    try { Object.defineProperty(Object.getPrototypeOf(window), name, { get: function () { return s; }, configurable: true }); } catch (e) {}
  }
}
install("localStorage");
install("sessionStorage");

var sent = 0;
function text(v) {
  try {
    if (v instanceof Error) return v.name + ": " + v.message;
    if (typeof v === "string") return v;
    return JSON.stringify(v);
  } catch (e) { return String(v); }
}
function report(kind, message, where) {
  if (sent >= 30) return;
  sent++;
  post({ type: "error", kind: kind, message: String(message).slice(0, 1000), where: where || "" });
}
window.addEventListener("error", function (e) {
  var el = e.target;
  if (el && el !== window && el.tagName) {
    report("resource", "불러오지 못했어요: " + (el.src || el.href || el.tagName), "");
    return;
  }
  report("error", e.error ? text(e.error) : e.message || "스크립트 오류", e.lineno ? e.lineno + ":" + e.colno : "");
}, true);
window.addEventListener("unhandledrejection", function (e) { report("rejection", text(e.reason), ""); });
document.addEventListener("securitypolicyviolation", function (e) {
  report("blocked", "보안 규칙으로 막혔어요: " + (e.blockedURI || "inline") + " (" + e.effectiveDirective + ")", "");
});
var origError = console.error;
console.error = function () {
  try { report("console", Array.prototype.map.call(arguments, text).join(" "), ""); } catch (e) {}
  return origError.apply(console, arguments);
};
document.addEventListener("DOMContentLoaded", function () { post({ type: "loaded" }); });
})();`.replace(/\n\s*/g, " ");
}

/** 사용자 HTML 의 <head> 맨 앞(없으면 <html> 뒤, 그것도 없으면 doctype 뒤)에 연결 코드를 넣습니다. */
export function injectBootstrap(html: string, script: string): string {
  const viewport = /<meta\b[^>]*\bname\s*=\s*["']?viewport\b/i.test(html)
    ? ""
    : '<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">';
  const tag = `<meta charset="utf-8">${viewport}<script>${script}</script>`;
  for (const re of [/<head(?:\s[^>]*)?>/i, /<html(?:\s[^>]*)?>/i, /^\s*<!doctype[^>]*>/i]) {
    const m = re.exec(html);
    if (m) {
      const at = m.index + m[0].length;
      return html.slice(0, at) + tag + html.slice(at);
    }
  }
  return tag + html;
}

/** 표가 만료됐거나 틀렸을 때. 부모가 새 표로 다시 열 수 있게 알립니다. */
export function runErrorPage(kind: "expired" | "failed", parentOrigin: string): string {
  const message =
    kind === "expired"
      ? "실행 시간이 지났어요. 앱 화면을 새로 열어 주세요."
      : "앱을 불러오지 못했어요. 잠시 뒤에 다시 열어 주세요.";
  return `<!doctype html><html lang="ko"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<script>if (window.parent !== window) window.parent.postMessage({ __ourkit: 1, type: ${scriptJson(kind)} }, ${scriptJson(parentOrigin)});</script>
<style>body{font-family:system-ui,sans-serif;margin:0;padding:48px 24px;text-align:center;color:#555}</style>
</head><body><p>${message}</p></body></html>`;
}
