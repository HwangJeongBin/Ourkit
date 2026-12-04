/**
 * 2-0 확인 실험(임시). 휴대폰 브라우저에서 HTML 앱 실행 방식이 되는지 확인합니다.
 *   /run/lab        부모 화면: sandbox iframe 을 띄우고 결과를 표로 보여 줌
 *   /run/lab/frame  격리 칸: 응답 헤더 CSP(sandbox 포함) 아래에서 여러 기능을 시험
 * 데이터·로그인과 무관합니다. 2-2(실행) 구현 때 지웁니다. 설계: docs/stage2-design.md 3장.
 */

export const LAB_CDN = [
  "https://cdn.tailwindcss.com",
  "https://cdn.jsdelivr.net",
  "https://unpkg.com",
  "https://cdnjs.cloudflare.com",
] as const;

const SANDBOX = "allow-scripts allow-forms allow-modals";

export function labFrameCsp(): string {
  const cdn = LAB_CDN.join(" ");
  return [
    `sandbox ${SANDBOX}`,
    "default-src 'none'",
    `script-src 'unsafe-inline' 'unsafe-eval' ${cdn}`,
    `style-src 'unsafe-inline' ${cdn} https://fonts.googleapis.com`,
    `font-src data: ${cdn} https://fonts.gstatic.com`,
    "img-src data: blob: https:",
    "media-src data: blob:",
    "connect-src 'none'",
    "form-action 'none'",
    "frame-src 'none'",
    "base-uri 'none'",
  ].join("; ");
}

const PARENT = `<!doctype html>
<html lang="ko"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Ourkit 실행 실험</title>
<style>
body{font-family:system-ui,sans-serif;margin:0;padding:16px;background:#fffaf3;color:#222}
h1{font-size:18px;margin:0 0 4px} p{margin:4px 0 12px;font-size:14px;color:#555}
iframe{width:100%;height:220px;border:2px dashed #f0a;border-radius:12px;background:#fff}
table{width:100%;border-collapse:collapse;font-size:13px;margin-top:12px}
td{border-bottom:1px solid #eee;padding:6px 4px;vertical-align:top}
td.r{width:44px;text-align:center;font-weight:700}
.ok{color:#0a7d33}.no{color:#c0262d}.wait{color:#999}
button,a.btn{display:block;width:100%;box-sizing:border-box;margin-top:10px;padding:14px;border:0;border-radius:12px;background:#ff6b5b;color:#fff;font-size:16px;text-align:center;text-decoration:none}
a.btn{background:#555}
#sum{font-weight:700;font-size:16px}
</style></head><body>
<h1>Ourkit 실행 실험 (2-0)</h1>
<p>10초쯤 기다리면 결과가 채워져요. 끝나면 <b>[결과 복사]</b>를 눌러 대화창에 붙여 주세요.</p>
<iframe id="f" sandbox="${SANDBOX}" src="/run/lab/frame"></iframe>
<div id="sum" class="wait">검사 중…</div>
<table id="t"></table>
<button id="copy">결과 복사</button>
<a class="btn" href="/run/lab/frame" target="_blank" rel="noopener">격리 칸 주소를 직접 열기(이것도 격리되는지 확인)</a>
<script>
var results = {};
var order = [];
var NAMES = {
  origin_null: "격리 칸 출처가 없음(null)",
  ls_blocked_default: "원래 localStorage 는 막혀 있음",
  cookie_blocked: "쿠키 접근 막힘",
  ls_override: "localStorage 대체품 끼워 넣기",
  ls_bare: "localStorage.setItem/getItem 동작",
  ls_window: "window·self·globalThis 모두 대체품",
  ls_props: "localStorage.이름 = 값 방식도 동작",
  ls_len: "length·key()·clear() 동작",
  ss_override: "sessionStorage 대체품",
  eval_ok: "인라인 스크립트·eval 허용",
  form_ok: "form 제출 이벤트(preventDefault) 동작",
  fetch_ext_blocked: "외부 주소 fetch 차단",
  fetch_self_blocked: "우리 서버 fetch 도 차단",
  cdn_script: "CDN 스크립트(jsdelivr) 불러오기",
  tailwind: "Tailwind CDN 불러오기",
  font: "구글 폰트 불러오기",
  img_cdn: "CDN 이미지",
  img_ext: "일반 외부 이미지(https)",
  popup_blocked: "새 창 열기 차단",
  msg_roundtrip: "부모와 메시지 주고받기",
  parent_sees_null: "부모가 받은 메시지 출처가 null",
  top_nav_blocked: "부모 화면 이동 차단"
};
var t = document.getElementById("t");
function set(id, ok, note) {
  if (!(id in results)) order.push(id);
  results[id] = { ok: ok, note: note || "" };
  render();
}
function render() {
  t.innerHTML = "";
  var pass = 0, fail = 0;
  order.forEach(function (id) {
    var r = results[id];
    if (r.ok) pass++; else fail++;
    var tr = document.createElement("tr");
    var a = document.createElement("td"); a.className = "r " + (r.ok ? "ok" : "no"); a.textContent = r.ok ? "통과" : "실패";
    var b = document.createElement("td"); b.textContent = (NAMES[id] || id) + (r.note ? " — " + r.note : "");
    tr.appendChild(a); tr.appendChild(b); t.appendChild(tr);
  });
  var s = document.getElementById("sum");
  s.className = fail ? "no" : "ok";
  s.textContent = "통과 " + pass + " / 실패 " + fail + " (모두 " + Object.keys(NAMES).length + "개)";
}
var f = document.getElementById("f");
window.addEventListener("message", function (e) {
  if (e.source !== f.contentWindow) return;
  var m = e.data || {};
  if (m.type === "ping") {
    set("parent_sees_null", e.origin === "null", "origin=" + e.origin);
    e.source.postMessage({ type: "pong" }, "*");
  } else if (m.type === "result") {
    set(m.id, !!m.ok, m.note);
  } else if (m.type === "done") {
    setTimeout(function () { set("top_nav_blocked", location.hash !== "#nav", location.hash ? "hash=" + location.hash : ""); }, 500);
  }
});
document.getElementById("copy").onclick = function () {
  var lines = ["[Ourkit 2-0 결과]", navigator.userAgent, document.getElementById("sum").textContent];
  Object.keys(NAMES).forEach(function (id) {
    var r = results[id];
    lines.push((r ? (r.ok ? "O " : "X ") : "- ") + id + (r && r.note ? " (" + r.note + ")" : ""));
  });
  var text = lines.join("\\n");
  var done = function () { document.getElementById("copy").textContent = "복사했어요"; };
  if (navigator.clipboard) navigator.clipboard.writeText(text).then(done, function () { prompt("길게 눌러 복사해 주세요", text); });
  else prompt("길게 눌러 복사해 주세요", text);
};
</script>
</body></html>`;

const FRAME = `<!doctype html>
<html lang="ko"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>격리 칸</title>
<script>
/* ── Ourkit 연결 코드 자리(사용자 HTML 보다 먼저 실행) ── */
(function () {
  var embedded = window.parent !== window;
  function report(id, ok, note) {
    if (embedded) window.parent.postMessage({ type: "result", id: id, ok: ok, note: note || "" }, "*");
    var el = document.getElementById("log");
    var line = (ok ? "O " : "X ") + id + (note ? " (" + note + ")" : "");
    if (el) el.textContent += line + "\\n"; else (window.__early = window.__early || []).push(line);
  }
  window.__report = report;
  report("origin_null", self.origin === "null", "self.origin=" + self.origin);

  var blocked = false, note = "";
  try { var x = window.localStorage; x.setItem("t", "1"); note = "막히지 않음"; } catch (e) { blocked = true; note = e && e.name; }
  report("ls_blocked_default", blocked, note);

  var cb = false; try { var c = document.cookie; cb = false; note = "읽힘:" + c.length; } catch (e) { cb = true; note = e && e.name; }
  report("cookie_blocked", cb, note);

  function makeStorage() {
    var data = new Map();
    var api = {
      getItem: function (k) { k = String(k); return data.has(k) ? data.get(k) : null; },
      setItem: function (k, v) { data.set(String(k), String(v)); },
      removeItem: function (k) { data.delete(String(k)); },
      clear: function () { data.clear(); },
      key: function (i) { var ks = Array.from(data.keys()); return i < ks.length ? ks[i] : null; }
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
    var s = makeStorage(), how = "";
    try { Object.defineProperty(window, name, { value: s, configurable: true, enumerable: true, writable: false }); how = "window"; } catch (e) { how = ""; }
    if (window[name] !== s) {
      try { Object.defineProperty(Object.getPrototypeOf(window), name, { get: function () { return s; }, configurable: true }); how = "prototype"; } catch (e) {}
    }
    return { ok: window[name] === s, how: how || "실패" };
  }
  var r1 = install("localStorage");
  report("ls_override", r1.ok, r1.how);
  var r2 = install("sessionStorage");
  report("ss_override", r2.ok, r2.how);
})();
</script>
<style>body{font-family:system-ui,sans-serif;margin:8px;font-size:12px}pre{white-space:pre-wrap;margin:0}</style>
</head><body>
<form id="fm"><input name="a" value="1"><button>보내기</button></form>
<button id="al" type="button">alert 확인(눌러 보세요)</button>
<pre id="log"></pre>
<script>
/* ── 여기부터는 "사용자 HTML" 이라고 생각하고 평범하게 씁니다 ── */
var R = window.__report;
(window.__early || []).forEach(function (l) { document.getElementById("log").textContent += l + "\\n"; });
var pending = 0;
function later(fn) { pending++; return function () { try { fn.apply(null, arguments); } finally { pending--; finish(); } }; }
var finished = false;
function finish() {
  if (pending || finished) return;
  finished = true;
  if (window.parent !== window) window.parent.postMessage({ type: "done" }, "*");
}

try { localStorage.setItem("todo", JSON.stringify([1, 2])); R("ls_bare", localStorage.getItem("todo") === "[1,2]" && localStorage.getItem("없음") === null); }
catch (e) { R("ls_bare", false, e && e.name); }
try { R("ls_window", window.localStorage === localStorage && self.localStorage === localStorage && globalThis.localStorage === localStorage); }
catch (e) { R("ls_window", false, e && e.name); }
try { localStorage.score = 7; R("ls_props", localStorage.getItem("score") === "7" && localStorage["score"] === "7"); }
catch (e) { R("ls_props", false, e && e.name); }
try { var n = localStorage.length, k = localStorage.key(0); localStorage.clear(); R("ls_len", n === 2 && typeof k === "string" && localStorage.length === 0, "length=" + n); }
catch (e) { R("ls_len", false, e && e.name); }
try { sessionStorage.setItem("s", "1"); R("ss_override", sessionStorage.getItem("s") === "1", "사용 확인"); } catch (e) { R("ss_override", false, e && e.name); }

try { R("eval_ok", eval("1+1") === 2 && new Function("return 3")() === 3); } catch (e) { R("eval_ok", false, e && e.name); }

var fm = document.getElementById("fm"), submitted = false;
fm.addEventListener("submit", function (e) { e.preventDefault(); submitted = true; });
try { fm.requestSubmit ? fm.requestSubmit() : fm.dispatchEvent(new Event("submit", { cancelable: true })); } catch (e) {}
R("form_ok", submitted);
document.getElementById("al").onclick = function () { alert("alert 가 보이면 성공이에요"); };

function expectBlocked(id, url) {
  var done = later(function (ok, note) { R(id, ok, note); });
  var timer = setTimeout(function () { done(true, "응답 없음(시간 초과)"); }, 6000);
  fetch(url, { mode: "no-cors" }).then(function () { clearTimeout(timer); done(false, "요청이 나감"); },
    function (e) { clearTimeout(timer); done(true, e && e.name); });
}
expectBlocked("fetch_ext_blocked", "https://example.com/");
expectBlocked("fetch_self_blocked", "/health");

function loadScript(id, src, check) {
  var done = later(function (ok, note) { R(id, ok, note); });
  var s = document.createElement("script");
  s.src = src;
  s.onload = function () { done(check(), ""); };
  s.onerror = function () { done(false, "불러오기 실패"); };
  document.head.appendChild(s);
}
loadScript("cdn_script", "https://cdn.jsdelivr.net/npm/canvas-confetti@1.9.3/dist/confetti.browser.min.js", function () { return typeof window.confetti === "function"; });
loadScript("tailwind", "https://cdn.tailwindcss.com/3.4.17", function () { return typeof window.tailwind === "object"; });

(function () {
  var done = later(function (ok, note) { R("font", ok, note); });
  var l = document.createElement("link");
  l.rel = "stylesheet"; l.href = "https://fonts.googleapis.com/css2?family=Jua&display=swap";
  l.onload = function () { done(true); }; l.onerror = function () { done(false, "불러오기 실패"); };
  document.head.appendChild(l);
})();

function loadImg(id, src) {
  var done = later(function (ok, note) { R(id, ok, note); });
  var i = new Image();
  i.onload = function () { done(i.naturalWidth > 0); };
  i.onerror = function () { done(false, "불러오기 실패"); };
  i.src = src;
}
loadImg("img_cdn", "https://cdn.jsdelivr.net/gh/twitter/twemoji@14.0.2/assets/72x72/1f600.png");
loadImg("img_ext", "https://www.google.com/favicon.ico");

try { var w = window.open("about:blank"); R("popup_blocked", !w, w ? "열림" : ""); if (w) w.close(); } catch (e) { R("popup_blocked", true, e && e.name); }

if (window.parent !== window) {
  var gotPong = later(function (ok, note) { R("msg_roundtrip", ok, note); });
  var pt = setTimeout(function () { gotPong(false, "답 없음"); gotPong = function () {}; }, 4000);
  window.addEventListener("message", function (e) {
    if (e.source === window.parent && e.data && e.data.type === "pong") { clearTimeout(pt); gotPong(true); gotPong = function () {}; }
  });
  window.parent.postMessage({ type: "ping" }, "*");
  try { window.top.location.href = "/run/lab#nav"; } catch (e) {}
} else {
  document.getElementById("log").textContent += "(직접 연 화면: 부모 관련 검사는 건너뜀)\\n";
}
finish();
</script>
</body></html>`;

/** /run/lab* 이면 응답, 아니면 null */
export function labResponse(path: string): Response | null {
  const common = {
    "content-type": "text/html; charset=utf-8",
    "cache-control": "no-store",
    "x-robots-tag": "noindex",
    "x-content-type-options": "nosniff",
    "referrer-policy": "no-referrer",
  };
  if (path === "/run/lab") return new Response(PARENT, { headers: common });
  if (path === "/run/lab/frame") {
    return new Response(FRAME, {
      headers: { ...common, "content-security-policy": labFrameCsp() },
    });
  }
  return null;
}
