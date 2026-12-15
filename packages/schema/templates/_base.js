/* Ourkit 기본 템플릿 공통 도우미. 저장·함께 쓰기는 모두 window.ourkit 으로만 합니다. */
"use strict";

/** Ourkit 밖에서 파일을 그냥 열었을 때 쓰는 임시 저장소(메모리, 새로고침하면 사라짐) */
function memoryOurkit() {
  var me = { name: "나", canEdit: true };
  var kv = { me: {}, shared: {} };
  var kvSubs = {};
  var cols = {};
  var secrets = { answers: {}, locked: {} };
  var seq = 0;
  var draws = {}, bests = {};
  var photos = {};
  function col(name) {
    if (cols[name]) return cols[name];
    var rows = [];
    var subs = [];
    var copy = function () { return rows.map(function (r) { return Object.assign({}, r); }); };
    var emit = function () { subs.forEach(function (f) { f(copy()); }); };
    cols[name] = {
      add: async function (data) {
        var now = new Date().toISOString();
        var r = { id: "m" + ++seq, data: data, author: { name: me.name, isMe: true }, createdAt: now, updatedAt: now };
        rows.push(r); emit(); return r;
      },
      list: async function () { return copy(); },
      update: async function (id, data) {
        var r = rows.find(function (x) { return x.id === id; });
        if (r) { r.data = Object.assign({}, r.data, data); r.updatedAt = new Date().toISOString(); }
        emit(); return r;
      },
      remove: async function (id) { rows = rows.filter(function (x) { return x.id !== id; }); emit(); return true; },
      watch: function (cb) { subs.push(cb); cb(copy()); return function () { subs = subs.filter(function (f) { return f !== cb; }); }; }
    };
    return cols[name];
  }
  var norm = function (s) { return String(s).replace(/\s+/g, "").toLowerCase(); };
  return {
    ready: async function () { return { me: me, app: { title: document.title } }; },
    members: async function () { return [{ name: me.name, isMe: true }]; },
    me: { get: async function (k) { return kv.me[k] ?? null; }, set: async function (k, v) { kv.me[k] = v; return true; } },
    shared: {
      get: async function (k) { return kv.shared[k] ?? null; },
      set: async function (k, v) { kv.shared[k] = v; (kvSubs[k] || []).forEach(function (f) { f(v); }); return true; },
      watch: function (k, cb) {
        kvSubs[k] = (kvSubs[k] || []).concat([cb]);
        cb(kv.shared[k] ?? null);
        return function () { kvSubs[k] = kvSubs[k].filter(function (f) { return f !== cb; }); };
      }
    },
    collection: col,
    /* 방: Ourkit 밖에서는 나 혼자 있는 방(신호를 받을 사람이 없음) */
    room: {
      on: function (k, cb) { if (k === "people") setTimeout(function () { cb([{ name: me.name, isMe: true }]); }, 0); return function () {}; },
      send: async function () { return true; }
    },
    scores: function (n) {
      return {
        submit: async function (s, o) {
          var lower = !!(o && o.lowerIsBetter), b = bests[n];
          var improved = b === undefined || (lower ? s < b : s > b);
          if (improved) bests[n] = s;
          return { best: bests[n], improved: improved };
        },
        top: async function () { return bests[n] === undefined ? [] : [{ rank: 1, name: me.name, score: bests[n], isMe: true }]; }
      };
    },
    secret: {
      check: async function (k, a) { return { correct: (secrets.answers[k] || []).some(function (x) { return norm(x) === norm(a); }) }; },
      get: async function () { return secrets; },
      set: async function (p) {
        ["answers", "locked"].forEach(function (part) {
          Object.entries((p && p[part]) || {}).forEach(function (e) {
            if (e[1] === null) delete secrets[part][e[0]];
            else secrets[part][e[0]] = part === "answers" && !Array.isArray(e[1]) ? [e[1]] : e[1];
          });
        });
        return true;
      }
    },
    locked: { open: async function (k) { var l = secrets.locked[k]; if (!l) throw new Error("찾을 수 없습니다."); return l.openAt && new Date(l.openAt) > new Date() ? { open: false, until: l.openAt } : { open: true, content: l.content }; } },
    draw: {
      manitto: async function () { return { giveTo: null }; },
      deal: async function (k, cards, rest) { return { card: null, total: 0 }; },
      pick: async function (k, c, n) { if (!draws[k]) draws[k] = c.slice().sort(function () { return Math.random() - 0.5; }).slice(0, n || 1); return draws[k]; }
    },
    photo: {
      add: async function (file) { var id = "p" + ++seq; photos[id] = { url: URL.createObjectURL(file), createdAt: new Date().toISOString() }; return { id: id }; },
      url: async function (id) { if (!photos[id]) throw new Error("찾을 수 없습니다."); return photos[id].url; },
      list: async function () { return Object.keys(photos).map(function (id) { return { id: id, author: { name: me.name, isMe: true }, canRemove: true, createdAt: photos[id].createdAt }; }); },
      remove: async function (id) { delete photos[id]; return true; }
    }
  };
}

var OK = window.ourkit || memoryOurkit();

/** 요소 만들기: h("button", { class: "btn", onclick: fn }, "글자", 자식요소…) */
function h(tag, props) {
  var el = document.createElement(tag);
  Object.entries(props || {}).forEach(function (e) {
    var k = e[0], v = e[1];
    if (v === null || v === undefined || v === false) return;
    if (k.slice(0, 2) === "on") el.addEventListener(k.slice(2), v);
    else if (k === "class") el.className = v;
    else if (k === "style" && typeof v === "object") Object.assign(el.style, v);
    else if (k === "value") el.value = v;
    else el.setAttribute(k, v === true ? "" : String(v));
  });
  for (var i = 2; i < arguments.length; i++) add(el, arguments[i]);
  return el;
}
function add(el, kid) {
  if (kid === null || kid === undefined || kid === false) return;
  if (Array.isArray(kid)) kid.forEach(function (k) { add(el, k); });
  else el.append(kid instanceof Node ? kid : String(kid));
}
// 안을 비우고 다시 채우기. h() 처럼 false·null 은 건너뛰고 배열은 펼칩니다.
function fill(el) {
  el.replaceChildren();
  for (var i = 1; i < arguments.length; i++) add(el, arguments[i]);
  return el;
}
function $(sel) { return document.querySelector(sel); }

var toastTimer = null;
function toast(msg) {
  var old = $(".toast");
  if (old) old.remove();
  var t = h("div", { class: "toast", role: "status" }, msg);
  document.body.append(t);
  clearTimeout(toastTimer);
  toastTimer = setTimeout(function () { t.remove(); }, 2600);
}

/** 저장 같은 동작: 실패하면 안내만(앱은 계속 동작). 버튼을 넘기면 끝날 때까지 막아 둠. */
async function act(fn, btn) {
  if (btn) btn.disabled = true;
  try { return await fn(); }
  catch (e) { toast((e && e.message) || "잠시 뒤 다시 시도해 주세요."); console.warn(e); }
  finally { if (btn) btn.disabled = false; }
}

/** 아래에서 올라오는 창. body 는 요소, onSave 가 false 를 돌려주면 닫지 않음. */
function sheet(title, body, opts) {
  opts = opts || {};
  var bg = h("div", { class: "sheet-bg" });
  var close = function () { bg.remove(); };
  var save = opts.onSave && h("button", { class: "btn", onclick: async function (e) {
    var r = await act(opts.onSave, e.currentTarget);
    if (r !== false) close();
  } }, opts.saveText || "저장");
  bg.append(h("div", { class: "sheet", role: "dialog", "aria-label": title },
    h("div", { class: "sheet-head" }, h("h2", null, title), h("button", { class: "icon-btn", "aria-label": "닫기", onclick: close }, "✕")),
    body,
    h("div", { class: "sheet-foot" }, h("button", { class: "btn sub", onclick: close }, opts.cancelText || "닫기"), save)));
  bg.addEventListener("click", function (e) { if (e.target === bg) close(); });
  document.body.append(bg);
  return close;
}

/** 탭: tabs([["a","이름"],…], 처음, (id) => 그리기) → 탭 줄 요소 */
function tabs(items, first, onPick) {
  var cur = first;
  var bar = h("div", { class: "tabs", role: "tablist" });
  function draw() {
    bar.replaceChildren.apply(bar, items.map(function (it) {
      return h("button", { role: "tab", "aria-selected": String(it[0] === cur), onclick: function () { cur = it[0]; draw(); onPick(cur); } }, it[1]);
    }));
  }
  draw();
  onPick(cur);
  return bar;
}

/**
 * 함께 쓰는 기록을 화면과 이어 줌: 누가 바꾸면 바로(실시간 알림)·화면 돌아올 때 새로 받고, 바꾼 뒤엔 reload().
 * 내용이 그대로면 다시 그리지 않음(쓰던 글이 날아가지 않게).
 */
function live(name, cb) {
  var c = OK.collection(name);
  var last = [];
  var seen = null;
  function got(rows) {
    var sig = JSON.stringify(rows);
    last = rows;
    if (sig === seen) return;
    seen = sig;
    cb(rows);
  }
  var stop = c.watch(got);
  return {
    col: c,
    rows: function () { return last; },
    reload: async function () { got(await c.list()); return last; },
    stop: stop
  };
}

/** 앱 시작: 이름·멤버를 받아 main 을 부름. 실패하면 다시 시도 버튼. */
async function boot(main) {
  var root = $("#app");
  root.replaceChildren(h("p", { class: "muted center pad" }, "불러오는 중…"));
  try {
    var r = await OK.ready();
    var members = await OK.members();
    root.replaceChildren();
    if (!window.ourkit) root.append(h("div", { class: "notice" }, "Ourkit에 올리면 저장돼요. 지금은 임시로 동작해요."));
    await main({ me: r.me, app: r.app, members: members, canEdit: !!(r.me && r.me.canEdit), root: root });
  } catch (e) {
    console.error(e);
    root.replaceChildren(h("div", { class: "card center" },
      h("p", null, "앱을 불러오지 못했어요."),
      h("p", { class: "muted small", style: { margin: "6px 0 12px" } }, (e && e.message) || ""),
      h("button", { class: "btn sub", onclick: function () { boot(main); } }, "다시 시도")));
  }
}

/** 날짜 도우미(한국 시간 기준 YYYY-MM-DD) */
function ymd(d) {
  var k = new Date((d ? new Date(d) : new Date()).getTime() + 9 * 3600 * 1000);
  return k.toISOString().slice(0, 10);
}
function addDays(day, n) {
  var d = new Date(day + "T00:00:00Z");
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}
function daysBetween(a, b) {
  return Math.round((new Date(b + "T00:00:00Z") - new Date(a + "T00:00:00Z")) / 86400000);
}
var WEEK = ["일", "월", "화", "수", "목", "금", "토"];
function prettyDay(day) {
  var d = new Date(day + "T00:00:00Z");
  var y = day.slice(0, 4) !== ymd().slice(0, 4) ? d.getUTCFullYear() + "년 " : "";
  return y + (d.getUTCMonth() + 1) + "월 " + d.getUTCDate() + "일 (" + WEEK[d.getUTCDay()] + ")";
}
function won(n) { return Math.round(n).toLocaleString("ko-KR") + "원"; }
function uid() { return Math.random().toString(36).slice(2, 9); }
