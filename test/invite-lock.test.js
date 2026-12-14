// Sekmeler arası davet limiti kilidi regresyonları: `node --test`
// İki "sekme" (ayrı vm bağlamları) paylaşılan depo + paylaşılan sahte navigator.locks üzerinde koşar:
// sekme A kilit içindeyken (gate okundu, gönderim sürüyor) sekme B aynı sayaçla gönderemez.
// Otomatik tur (send.js run) busy'de tried'a eklemeden bekler; manuel kopya tıklaması (people.js wire)
// busy'de kart+panelde bilgi gösterir; kilit düşünce her iki yol da taze sayaçla limit denetimini yeniden yapar.
const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");

const load2 = (name) => fs.readFileSync(path.join(__dirname, "..", "src", name), "utf8");
const combined = load2("core.js") + "\n" + load2("people.js") + "\n" + load2("send.js") +
  "\n;({ run, addEntry, withInviteLock, setBoxGrid: (el) => { boxGrid = el; }, setBox: (el) => { box = el; }, setScanned: (v) => { scanned = v; } })";
const DAY = 864e5;
const MID = new Date().setHours(0, 0, 0, 0);
const todaySeed = (n) => Array.from({ length: n }, (_, i) => MID + i * 1000); // bugün
const oldSeed = (n) => Array.from({ length: n }, (_, i) => MID - DAY + i * 1000); // dün: haftaya sayılır, bugüne değil

const matchTok = (el, tok) =>
  tok === "button" ? el.tagName === "BUTTON"
  : tok === 'a[href*="/in/"]' ? el.tagName === "A" && (el.href || el.getAttribute?.("href") || "").includes("/in/")
  : tok === "a" ? el.tagName === "A"
  : tok.startsWith("[role=") ? el.getAttribute("role") === tok.slice(6, -1)
  : tok === "dialog[open]" ? el.tagName === "DIALOG"
  : tok === "[role=button]" ? el.getAttribute("role") === "button"
  : tok.startsWith(".") ? (el.getAttribute("class") || "").split(/\s+/).includes(tok.slice(1))
  : el.tagName === tok.toUpperCase();
const match = (el, sel) => sel.split(",").some((t) => matchTok(el, t.trim()));

class El {
  constructor(tag, { href = "", text = "", aria = "", innerText, role = "", className = "" } = {}) {
    this.tagName = tag.toUpperCase();
    this.textContent = text;
    this.innerText = innerText ?? text;
    this.href = href;
    this._attrs = { "aria-label": aria, href };
    if (role) this._attrs.role = role;
    if (className) this._attrs.class = className;
    this.children = [];
    this.parentElement = null;
    this.isConnected = true;
    this.style = { cssText: "" };
    this.shadowRoot = null;
    this.clicked = 0;
    this._onClick = null;
    this._listeners = {};
    this._display = undefined;
  }
  append(...kids) { for (const k of kids) { k.parentElement = this; this.children.push(k); } return this; }
  setAttribute(n, v) { this._attrs[n] = v; }
  remove() {
    const p = this.parentElement;
    if (p) { p.children = p.children.filter((c) => c !== this); this.parentElement = null; }
  }
  getAttribute(n) { return this._attrs[n] ?? null; }
  contains(el) { for (let e = el; e; e = e.parentElement) if (e === this) return true; return false; }
  click() { this.clicked++; this._onClick?.(); }
  addEventListener(type, fn) { this._listeners[type] = fn; }
  scrollIntoView() {}
  getClientRects() { return this._display === "none" ? [] : [{}]; }
  querySelectorAll(sel) {
    const out = [];
    const walk = (e) => { for (const c of e.children) { if (match(c, sel)) out.push(c); walk(c); } };
    walk(this);
    return out;
  }
  querySelector(sel) { return this.querySelectorAll(sel)[0] || null; }
}

const card = ({ slug, name }) => {
  const a = new El("a", { href: `https://www.linkedin.com/in/${slug}/?trk=x`, text: name });
  const b = new El("button", { aria: `Invite ${name} to connect`, text: "Connect" });
  const el = new El("div", { innerText: `${name}\n3 mutual connections` }).append(a, new El("div").append(b));
  return { el, a, b };
};
const pending = (b) => { b.innerText = "Beklemede"; b.textContent = "Beklemede"; };
const evt = { preventDefault() {}, stopImmediatePropagation() {} };
const fastTimeout = (fn, ms, ...a) => setTimeout(fn, Math.max(1, Math.round((ms || 0) * 0.25)), ...a); // 0.25: gecikmeli gönderim penceresi test için yeterince geniş kalsın
const realSleep = (ms) => new Promise((r) => setTimeout(r, ms));
const until = async (fn, ms = 4000) => {
  const t0 = Date.now();
  while (!fn()) { if (Date.now() - t0 > ms) throw new Error("zaman aşımı: koşul oluşmadı"); await realSleep(5); }
};

// Paylaşılan kilit: gerçek navigator.locks gibi tek sahipli; ifAvailable ile meşgulken cb(null) çağrılır.
const makeLocks = () => {
  let held = false;
  return {
    request: async (name, options, cb) => {
      assert.equal(name, "linkedin-mutual-connect:invite");
      assert.equal(options.ifAvailable, true);
      if (held) return cb(null);
      held = true;
      try { return await cb({}); } finally { held = false; }
    },
  };
};

// Bir sekme: gerçek core+people+send, kendi sahte DOM'u; sayaç depodaki "sent"ten tazelenir (panel refresh taklidi).
const makeTab = (store, locks, { slug, name, cap = 1, hold = false } = {}) => {
  const doc = card({ slug, name });
  const clone = card({ slug, name });
  const body = new El("body").append(doc.el);
  const document = {
    body,
    querySelectorAll: (sel) => body.querySelectorAll(sel),
    querySelector: () => null,
    createElement: (tag) => new El(tag),
  };
  const s = { min: 1, cap, today: 0, week: 0, dry: false, status: "idle", msg: "" };
  const msgs = [];
  const opened = [];
  const sandbox = {
    document, MutationObserver: class { observe() {} }, URL, console,
    chrome: {
      storage: { local: {
        get: async (k) => (Array.isArray(k) ? Object.fromEntries(k.map((x) => [x, store[x]])) : { [k]: store[k] }),
        set: async (o) => Object.assign(store, o),
        remove: async (k) => { for (const x of [].concat(k)) delete store[x]; },
      } },
      runtime: { sendMessage: async () => null }, // arka plan yok: recordSent doğrudan yazma yedeğine düşer
    },
    location: { pathname: "/mynetwork/", href: "https://www.linkedin.com/mynetwork/grow/" },
    s, runId: 0,
    alive: (id) => id === sandbox.runId && s.status === "running",
    set: (o) => { msgs.push(o); Object.assign(s, o); },
    refresh: async () => {
      const now = Date.now();
      const wk = (store.sent || []).filter((t) => now - t < 7 * DAY);
      s.today = wk.filter((t) => t >= MID).length;
      s.week = wk.length;
    },
    pop: () => {},
    getComputedStyle: (el) => ({ display: el._display || "block", visibility: "visible" }),
    setTimeout: fastTimeout, clearTimeout,
    window: { open: (u) => opened.push(u) },
    ...(locks ? { navigator: { locks } } : {}),
  };
  const api = vm.runInNewContext(combined, sandbox);
  api.setBoxGrid(new El("div"));
  api.setBox({ scrollIntoView() {} });
  api.setScanned(true); // tarama sayfada bitti varsayılır: run() doğrudan gönderime gider
  let release = null;
  doc.b._onClick = hold ? () => { release = () => pending(doc.b); } : () => pending(doc.b);
  const entry = { clone: clone.el, src: doc.b, url: `https://www.linkedin.com/in/${slug}` };
  api.addEntry(entry, 3);
  return { ...api, sandbox, s, msgs, entry, doc, clone, handler: clone.b._listeners.click, release: () => release?.(), _opened: opened };
};
const cardFeedback = (entry) => entry.clone.querySelectorAll("[role=status]");

test("withInviteLock: meşgulken busy döner, kilit düşünce fn çalışır; kilitsiz ortamda doğrudan çalışır", async () => {
  const locks = makeLocks();
  const store = { sent: [] };
  const tab = makeTab(store, locks, { slug: "ali-yilmaz", name: "Ali Yılmaz" });
  let releaseFirst;
  const first = tab.withInviteLock(() => new Promise((r) => { releaseFirst = () => r("ok"); }));
  await until(() => typeof releaseFirst === "function"); // ilk iş kilidi aldı
  const busy = await tab.withInviteLock(() => assert.fail("meşgulken fn çalışmamalı"));
  assert.equal(busy.busy, true);
  assert.match(busy.why, /Başka bir davet işleniyor/);
  releaseFirst();
  assert.equal(await first, "ok");
  assert.equal(await tab.withInviteLock(async () => "serbest"), "serbest");

  const noLocks = makeTab({ sent: [] }, null, { slug: "ali-yilmaz", name: "Ali Yılmaz" });
  assert.equal(await noLocks.withInviteLock(async () => "yedek"), "yedek"); // navigator.locks yok: doğrudan çalışma
});

test("otomatik tur: iki sekme cap=1'de aynı anda son daveti yalnızca biri gönderir, öteki bekleyip limitte durur", async () => {
  const locks = makeLocks();
  const store = { sent: [] };
  const a = makeTab(store, locks, { slug: "ali-yilmaz", name: "Ali Yılmaz", cap: 1, hold: true });
  const b = makeTab(store, locks, { slug: "veli-kaya", name: "Veli Kaya", cap: 1 });

  const runA = a.run();
  await until(() => a.doc.b.clicked === 1); // A kilidi aldı, Bağlan'a bastı, Beklemede onayı belirsizde bekliyor
  const runB = b.run();
  await until(() => b.s.status === "running");
  await realSleep(150); // B kilidi isteyip busy ile beklemeli: tıklama yok, rozet/sıra da yazılmamalı
  assert.equal(b.doc.b.clicked, 0);
  assert.equal(b.entry.badge.textContent, "3 ortak"); // tried'a eklenmedi: sıra numarası verilmedi
  assert.equal(store.sent.length, 0);

  a.release();
  await Promise.all([runA, runB]);
  assert.equal(a.doc.b.clicked, 1);
  assert.equal(b.doc.b.clicked, 0); // limit aşıldı: kilit düşünce B taze sayaçla durdu
  assert.equal(store.sent.length, 1);
  assert.equal(a.s.msg, "Bitti");
  assert.match(b.s.msg, /Günlük limite ulaşıldı/);
  assert.equal(b.entry.badge.textContent, "3 ortak"); // B hiç denemedi sayılmadı
});

test("otomatik tur: cap=2'de busy bekleyen ikinci sekme kilit düşünce kendi davetini gönderir", async () => {
  const locks = makeLocks();
  const store = { sent: [] };
  const a = makeTab(store, locks, { slug: "ali-yilmaz", name: "Ali Yılmaz", cap: 2, hold: true });
  const b = makeTab(store, locks, { slug: "veli-kaya", name: "Veli Kaya", cap: 2 });

  const runA = a.run();
  await until(() => a.doc.b.clicked === 1);
  const runB = b.run();
  await until(() => b.s.status === "running");
  await realSleep(150);
  assert.equal(b.doc.b.clicked, 0); // A sürerken B gönderemez

  a.release();
  await Promise.all([runA, runB]);
  assert.equal(a.doc.b.clicked, 1);
  assert.equal(b.doc.b.clicked, 1); // kilit düşünce B bekleyip gönderdi
  assert.equal(store.sent.length, 2);
  assert.equal(b.entry.badge.textContent, "#1 · 3 ortak"); // B kendi turunda ilk sırayı aldı
  assert.equal(a.s.msg, "Bitti");
  assert.equal(b.s.msg, "Bitti");
});

test("manuel kopya: cap=1'de eşzamanlı tıklama busy bildirir, kilit düşünce yeniden deneme günlük limitte durur", async () => {
  const locks = makeLocks();
  const store = { sent: [] };
  const a = makeTab(store, locks, { slug: "ali-yilmaz", name: "Ali Yılmaz", cap: 1, hold: true });
  const b = makeTab(store, locks, { slug: "veli-kaya", name: "Veli Kaya", cap: 1 });

  const clickA = a.handler(evt);
  await until(() => a.doc.b.clicked === 1); // A kilit içinde gönderiyor
  assert.equal(a.clone.b.textContent, "Gönderiliyor…");

  await b.handler(evt); // B: kilit meşgul, hiçbiri çalışmadan kart+panel bildirir
  assert.equal(b.doc.b.clicked, 0);
  assert.equal(store.sent.length, 0);
  assert.equal(b.entry.busy, false); // yeniden denenebilir kalır
  assert.ok(!b.entry.sent && !b.entry.uncertain && !b.entry.preexisting);
  assert.equal(b.clone.b.textContent, "Connect"); // düğme durumu bozulmadı (Limit doldu/Gönderildi değil)
  assert.ok(!b.clone.b.disabled);
  assert.match(b.entry.why, /Başka bir davet işleniyor/);
  assert.equal(b.clone.b.title, "Başka bir davet işleniyor");
  let fb = cardFeedback(b.entry);
  assert.equal(fb.length, 1);
  assert.match(fb[0].textContent, /Başka bir davet işleniyor/);
  assert.ok(b.msgs.some((m) => /Başka bir davet işleniyor/.test(m.msg || "")));

  a.release();
  await clickA;
  assert.equal(a.entry.sent, true);
  assert.equal(store.sent.length, 1);
  assert.equal(a.clone.b.textContent, "Gönderildi");

  await b.handler(evt); // yeniden deneme: kilit serbest, taze sayaç today=1=cap ile limiti görür
  assert.equal(b.doc.b.clicked, 0);
  assert.equal(store.sent.length, 1); // limit aşılmadı
  assert.equal(b.s.today, 1);
  assert.equal(b.clone.b.textContent, "Limit doldu");
  assert.match(b.entry.why, /Günlük limite ulaşıldı/);
  fb = cardFeedback(b.entry);
  assert.equal(fb.length, 1);
  assert.match(fb[0].textContent, /Günlük limite ulaşıldı/);
  assert.ok(!b.entry.sent && !b.entry.uncertain);
});

test("manuel kopya: hafta WEEK_CAP-1'deyken eşzamanlı tıklama busy, ikinci deneme haftalık limitte durur", async () => {
  const locks = makeLocks();
  const store = { sent: [...oldSeed(99)] }; // hafta=99, bugün=0
  const a = makeTab(store, locks, { slug: "ali-yilmaz", name: "Ali Yılmaz", cap: 15, hold: true });
  const b = makeTab(store, locks, { slug: "veli-kaya", name: "Veli Kaya", cap: 15 });

  const clickA = a.handler(evt);
  await until(() => a.doc.b.clicked === 1);
  await b.handler(evt);
  assert.match(b.entry.why, /Başka bir davet işleniyor/);
  assert.equal(b.doc.b.clicked, 0);

  a.release();
  await clickA;
  assert.equal(store.sent.length, 100); // hafta tavana oturdu

  await b.handler(evt);
  assert.equal(b.doc.b.clicked, 0);
  assert.equal(store.sent.length, 100); // haftalık limit aşılmadı
  assert.equal(b.s.week, 100);
  assert.equal(b.s.today, 1); // günlük limit dolmadı: engel haftalık
  assert.match(b.entry.why, /Haftalık limite ulaşıldı/);
  assert.match(cardFeedback(b.entry)[0].textContent, /Haftalık limite ulaşıldı/);
});

test("kilit yoksa (navigator.locks yok) manuel gönderim doğrudan çalışır ve sayacı artırır", async () => {
  const store = { sent: [] };
  const tab = makeTab(store, null, { slug: "ali-yilmaz", name: "Ali Yılmaz", cap: 1 });
  await tab.handler(evt);
  assert.equal(tab.doc.b.clicked, 1);
  assert.equal(tab.entry.sent, true);
  assert.equal(store.sent.length, 1);
  assert.equal(tab.clone.b.textContent, "Gönderildi");
});
