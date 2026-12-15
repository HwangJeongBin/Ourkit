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
    // 외부 이미지는 허용합니다(결정 2026-12-05, 링크 공개 때 다시 봄: 2026-12-13). 실행 칸은 별도 주소라
    // 쿠키·토큰이 없고, 앱이 받는 기록은 보는 사람이 원래 볼 수 있는 것뿐이라 이미지 주소로 새어도 더 드러나는 게 없습니다.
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
  /** 보는 사람 본인의 localStorage 첫 내용(설계 3.4) */
  local?: Record<string, string> | null;
}

/** localStorage 대체품 한도(LOCAL_STORAGE_MAX_BYTES 와 같은 계산: 저장 내용 JSON 의 UTF-8 바이트) */
const LOCAL_MAX = 256 * 1024;

/**
 * 끼워 넣는 연결 코드(사용자 스크립트보다 먼저 실행). 하는 일:
 * 1) window.ourkit 연결 다리(설계 4장): 부모에게 call 메시지를 보내고 result 를 기다림(20초 제한).
 *    부모 창·부모 출처에서 온 result 만 받습니다. 어느 앱의 누구인지는 부모가 정합니다.
 * 2) localStorage 를 서버에 저장되는 대체품으로(첫 내용은 BOOT.local, 쓰기는 한 번에 모아 바로
 *    부모에게 넘김 — 부모가 최신 내용을 들고 있다가 keepalive 로 보내서 새로고침해도 남음.
 *    256KB 넘으면 QuotaExceededError). sessionStorage 는 메모리만.
 * 3) 스크립트 오류·처리 안 된 Promise 거절·console.error·불러오기 실패·보안 규칙 차단을 부모에게 전달
 * 4) 화면이 그려지면 부모에게 알림
 * 5) watch: 부모의 실시간 연결이 "바뀜"(changed)을 전하면 다시 읽음. 연결이 살아 있으면(live) 보조로
 *    60초마다, 아니면 10초마다 다시 읽음
 * 문자열 안에 백틱과 ${ 를 쓰지 않습니다. 한 줄로 합쳐 넣으므로(사용자 HTML 의 줄 번호 유지)
 * 문장마다 세미콜론을 붙이고 // 주석을 쓰지 않습니다.
 */
export function bootstrapScript(boot: RunBoot): string {
  const b = { title: boot.title, parentOrigin: boot.parentOrigin, local: boot.local ?? {} };
  return `(function () {
"use strict";
var BOOT = ${scriptJson(b)};
var LOCAL_MAX = ${LOCAL_MAX};
var parentWin = window.parent !== window ? window.parent : null;
function post(m) {
  if (!parentWin) return false;
  m.__ourkit = 1;
  try { parentWin.postMessage(m, BOOT.parentOrigin); return true; } catch (e) { return false; }
}
window.__ourkitBoot = { title: BOOT.title };

var seq = 0;
var waiting = new Map();
function bridgeError(code, message) {
  var e = new Error(message);
  e.name = "OurkitError";
  e.code = code;
  return e;
}
function call(method, args, o) {
  return new Promise(function (resolve, reject) {
    var payload;
    if (o && o.raw) { payload = args; } else {
      try { payload = JSON.parse(JSON.stringify(args)); } catch (e) {
        reject(bridgeError("bad_request", "JSON으로 바꿀 수 없는 값이에요."));
        return;
      }
    }
    seq++;
    var id = seq;
    var timer = setTimeout(function () {
      waiting.delete(id);
      reject(bridgeError("timeout", "Ourkit이 응답하지 않아요. 잠시 뒤 다시 해 주세요."));
    }, o && o.ms ? o.ms : 20000);
    waiting.set(id, { resolve: resolve, reject: reject, timer: timer });
    if (!post({ type: "call", id: id, method: method, args: payload })) {
      clearTimeout(timer);
      waiting.delete(id);
      reject(bridgeError("unavailable", "Ourkit 앱 화면 안에서만 쓸 수 있어요."));
    }
  });
}
var liveOpen = false;
var watchers = new Set();
var roomPeople = null;
var roomFns = { people: new Set(), signal: new Set() };
function roomEmit(kind, a, b) {
  roomFns[kind].forEach(function (fn) {
    try { fn(a, b); } catch (err) { report("error", text(err), "room " + kind); }
  });
}
function person(p) { return Object.freeze({ name: String(p && p.name || ""), isMe: !!(p && p.isMe) }); }
function notify(target, name) {
  watchers.forEach(function (w) {
    if (target === null || (w.target === target && w.name === name)) w.load();
  });
}
window.addEventListener("message", function (e) {
  if (!parentWin || e.source !== parentWin || e.origin !== BOOT.parentOrigin) return;
  var m = e.data;
  if (!m || m.__ourkit !== 1) return;
  if (m.type === "changed") {
    e.stopImmediatePropagation();
    notify(m.target === "records" || m.target === "kv" ? m.target : null, String(m.name));
    return;
  }
  if (m.type === "live") {
    e.stopImmediatePropagation();
    liveOpen = m.open === true;
    return;
  }
  if (m.type === "people") {
    e.stopImmediatePropagation();
    if (!Array.isArray(m.people)) return;
    roomPeople = Object.freeze(m.people.map(person));
    roomEmit("people", roomPeople);
    return;
  }
  if (m.type === "signal") {
    e.stopImmediatePropagation();
    roomEmit("signal", m.data === undefined ? null : m.data, person(m.from));
    return;
  }
  if (m.type !== "result") return;
  e.stopImmediatePropagation();
  var w = waiting.get(m.id);
  if (!w) return;
  waiting.delete(m.id);
  clearTimeout(w.timer);
  if (m.ok) { w.resolve(m.value); return; }
  var err = m.error || {};
  w.reject(bridgeError(String(err.code || "error"), String(err.message || "요청을 처리하지 못했어요.")));
});

function watcher(target, name, read, cb) {
  if (typeof cb !== "function") throw bridgeError("bad_request", "watch 에는 함수를 넘겨 주세요.");
  var stopped = false;
  var busy = false;
  var again = false;
  var last = 0;
  function load() {
    if (stopped || document.visibilityState === "hidden") return;
    if (busy) { again = true; return; }
    busy = true;
    again = false;
    last = Date.now();
    read().then(function (v) {
      busy = false;
      if (!stopped) cb(v);
      if (again) load();
    }, function (e) {
      busy = false;
      report("rejection", text(e), "watch " + name);
      if (again) load();
    });
  }
  var w = { target: target, name: name, load: load };
  watchers.add(w);
  var timer = setInterval(function () { if (!liveOpen || Date.now() - last >= 60000) load(); }, 10000);
  function onShow() { if (document.visibilityState === "visible") load(); }
  document.addEventListener("visibilitychange", onShow);
  load();
  return function () {
    stopped = true;
    watchers.delete(w);
    clearInterval(timer);
    document.removeEventListener("visibilitychange", onShow);
  };
}
function collection(name) {
  name = String(name);
  return Object.freeze({
    add: function (data) { return call("collection.add", [name, data]); },
    list: function () { return call("collection.list", [name]); },
    update: function (id, data) { return call("collection.update", [name, String(id), data]); },
    remove: function (id) { return call("collection.remove", [name, String(id)]); },
    watch: function (cb) {
      return watcher("records", name, function () { return call("collection.list", [name]); }, cb);
    }
  });
}
var photoUrls = new Map();
var photo = Object.freeze({
  add: function (file) {
    if (!(file instanceof Blob)) return Promise.reject(bridgeError("bad_request", "사진 파일(File)을 넘겨 주세요."));
    return call("photo.add", [file], { raw: true, ms: 90000 });
  },
  list: function () { return call("photo.list", []); },
  url: function (id) {
    id = String(id);
    var hit = photoUrls.get(id);
    if (hit) return hit;
    var p = call("photo.get", [id], { ms: 60000 }).then(function (r) {
      return URL.createObjectURL(new Blob([r.bytes], { type: r.type }));
    });
    photoUrls.set(id, p);
    p.catch(function () { photoUrls.delete(id); });
    return p;
  },
  remove: function (id) {
    id = String(id);
    return call("photo.remove", [id]).then(function (v) {
      var hit = photoUrls.get(id);
      photoUrls.delete(id);
      if (hit) hit.then(function (u) { URL.revokeObjectURL(u); }, function () {});
      return v;
    });
  }
});
function scores(name) {
  name = String(name);
  return Object.freeze({
    submit: function (score, o) { return call("scores.submit", [name, Number(score), !!(o && o.lowerIsBetter)]); },
    top: function (n, o) {
      return call("scores.top", [name, n === undefined || n === null ? 10 : Number(n), o && typeof o.lowerIsBetter === "boolean" ? o.lowerIsBetter : null]);
    }
  });
}
var room = Object.freeze({
  on: function (kind, fn) {
    if (kind !== "people" && kind !== "signal") throw bridgeError("bad_request", "room.on 의 첫 값은 people 또는 signal 이어야 해요.");
    if (typeof fn !== "function") throw bridgeError("bad_request", "room.on 에는 함수를 넘겨 주세요.");
    roomFns[kind].add(fn);
    if (kind === "people" && roomPeople) {
      var now = roomPeople;
      Promise.resolve().then(function () { if (roomFns.people.has(fn)) { try { fn(now); } catch (err) { report("error", text(err), "room people"); } } });
    }
    return function () { roomFns[kind].delete(fn); };
  },
  send: function (data) { return call("room.send", [data === undefined ? null : data]); }
});
var ourkit = Object.freeze({
  ready: function () { return call("ready", []); },
  members: function () { return call("members", []); },
  me: Object.freeze({
    get: function (k) { return call("me.get", [String(k)]); },
    set: function (k, v) { return call("me.set", [String(k), v === undefined ? null : v]); }
  }),
  shared: Object.freeze({
    get: function (k) { return call("shared.get", [String(k)]); },
    set: function (k, v) { return call("shared.set", [String(k), v === undefined ? null : v]); },
    watch: function (k, cb) {
      k = String(k);
      return watcher("kv", k, function () { return call("shared.get", [k]); }, cb);
    }
  }),
  collection: collection,
  room: room,
  scores: scores,
  photo: photo,
  secret: Object.freeze({
    check: function (k, answer) { return call("secret.check", [String(k), String(answer)]); },
    get: function () { return call("secret.get", []); },
    set: function (patch) { return call("secret.set", [patch]); }
  }),
  locked: Object.freeze({ open: function (k) { return call("locked.open", [String(k)]); } }),
  draw: Object.freeze({
    manitto: function (k) { return call("draw.manitto", [String(k)]); },
    pick: function (k, c, n) { return call("draw.pick", [String(k), Array.isArray(c) ? c.map(String) : c, n === undefined ? 1 : n]); },
    deal: function (k, cards, rest, words) { return call("draw.deal", [String(k), Array.isArray(cards) ? cards.map(String) : cards, String(rest), Array.isArray(words) ? words.map(String) : words === undefined ? null : words]); }
  })
});
try { Object.defineProperty(window, "ourkit", { value: ourkit, enumerable: true }); } catch (e) {}

var encoder = new TextEncoder();
function entrySize(k, v) { return encoder.encode(JSON.stringify(k)).length + 1 + encoder.encode(JSON.stringify(v)).length; }
function makeStorage(initial, limit, onChange) {
  var data = new Map();
  var sum = 0;
  function bytes(nextSum, n) { return 2 + nextSum + (n > 1 ? n - 1 : 0); }
  Object.keys(initial || {}).forEach(function (k) {
    var v = initial[k];
    if (typeof v !== "string") return;
    data.set(k, v);
    if (limit) sum += entrySize(k, v);
  });
  function setItem(k, v) {
    k = String(k);
    v = String(v);
    if (data.get(k) === v) return;
    if (limit) {
      var next = sum - (data.has(k) ? entrySize(k, data.get(k)) : 0) + entrySize(k, v);
      if (bytes(next, data.size + (data.has(k) ? 0 : 1)) > limit) {
        throw new DOMException("저장 공간(256KB)을 넘었어요.", "QuotaExceededError");
      }
      sum = next;
    }
    data.set(k, v);
    if (onChange) onChange();
  }
  function removeItem(k) {
    k = String(k);
    if (!data.has(k)) return;
    if (limit) sum -= entrySize(k, data.get(k));
    data.delete(k);
    if (onChange) onChange();
  }
  var api = {
    getItem: function (k) { k = String(k); return data.has(k) ? data.get(k) : null; },
    setItem: setItem,
    removeItem: removeItem,
    clear: function () {
      if (data.size === 0) return;
      data.clear();
      sum = 0;
      if (onChange) onChange();
    },
    key: function (i) { var ks = Array.from(data.keys()); return i >= 0 && i < ks.length ? ks[i] : null; }
  };
  var proxy = new Proxy(api, {
    get: function (t, p) {
      if (p === "length") return data.size;
      if (p in t) return t[p];
      return typeof p === "string" && data.has(p) ? data.get(p) : undefined;
    },
    set: function (t, p, v) { if (p in t) return false; setItem(p, v); return true; },
    deleteProperty: function (t, p) { removeItem(p); return true; },
    has: function (t, p) { return p in t || data.has(String(p)); },
    ownKeys: function () { return Array.from(data.keys()); },
    getOwnPropertyDescriptor: function (t, p) {
      return data.has(String(p)) ? { value: data.get(String(p)), enumerable: true, configurable: true, writable: true } : undefined;
    }
  });
  function snapshot() {
    var o = Object.create(null);
    data.forEach(function (v, k) { o[k] = v; });
    return o;
  }
  return { proxy: proxy, snapshot: snapshot };
}
function install(name, s) {
  try { Object.defineProperty(window, name, { value: s, configurable: true, enumerable: true, writable: false }); } catch (e) {}
  if (window[name] !== s) {
    try { Object.defineProperty(Object.getPrototypeOf(window), name, { get: function () { return s; }, configurable: true }); } catch (e) {}
  }
}
var flushTimer = 0;
var dirty = false;
function flushLocal() {
  if (flushTimer) { clearTimeout(flushTimer); flushTimer = 0; }
  if (!dirty) return;
  dirty = false;
  call("local.set", [local.snapshot()]).catch(function (e) {
    report("rejection", "기기 저장 내용을 보내지 못했어요: " + text(e), "localStorage");
  });
}
var local = makeStorage(BOOT.local, LOCAL_MAX, function () {
  dirty = true;
  if (!flushTimer) flushTimer = setTimeout(flushLocal, 0);
});
install("localStorage", local.proxy);
install("sessionStorage", makeStorage(null, 0, null).proxy);
window.addEventListener("pagehide", flushLocal);
document.addEventListener("visibilitychange", function () { if (document.visibilityState === "hidden") flushLocal(); });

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
  post({ type: "error", kind: kind, message: String(message).slice(0, 1000), where: String(where || "").slice(0, 50) });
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
