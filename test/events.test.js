// Sayfadan ayrılınca bekleyen davetleri durdurma regresyon testleri: `node --test`
// Senaryolar: SPA rota değişimi (çalışan tur + cancelledRun token'ı), pagehide olayı,
// rota değişiminden sonra bekleyen otomatik gönderimin ve elle tıklanan kopyanın yeni davet göndermemesi.
const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");

const load2 = (name) => fs.readFileSync(path.join(__dirname, "..", "src", name), "utf8");
const HEDEF = "https://www.linkedin.com/in/ali-yilmaz";
const eventsSrc = load2("events.js");
const mainCombined = load2("core.js") + "\n" + load2("people.js") + "\n" + load2("send.js") +
  "\n;({ run, scan, addEntry, marks, setScanned: (v) => { scanned = v; }, setBox: (el) => { box = el; }, setBoxGrid: (el) => { boxGrid = el; } })";

// ---------- A) events.js: SPA rota değişimi + pagehide ----------
const loadEvents = ({ pathname = "/mynetwork/grow/", status = "running", profileToken = "tok1" } = {}) => {
  const timers = [];
  const handlers = {};
  const pageHandlers = {};
  const store = {};
  const location = { pathname };
  const s = { status, dry: false, msg: "", open: false, min: 10, cap: 15 };
  const host = { style: {} };
  let closed = 0, restored = 0;
  const context = {
    location, host, s, runId: 4, armed: true, scanned: true, profileToken,
    root: { addEventListener: (type, fn) => { handlers[type] = fn; } },
    addEventListener: (type, fn) => { pageHandlers[type] = fn; },
    setInterval: (fn) => timers.push(fn),
    onGrow: () => location.pathname.startsWith("/mynetwork/"),
    closeProfileTab() { closed++; },
    set: (values) => Object.assign(s, values),
    restoreWhenReady() { restored++; },
    scan() {}, run() {}, render() {}, restore() {}, resetMarks() {},
    chrome: {
      storage: {
        local: {
          set: async (o) => { Object.assign(store, o); },
          get: async (k) => (Array.isArray(k) ? Object.fromEntries(k.map((x) => [x, store[x]])) : { [k]: store[k] }),
        },
      },
    },
  };
  vm.runInNewContext(eventsSrc, context);
  return {
    context, timers, handlers, pageHandlers, store, location, s, host,
    closed: () => closed, restored: () => restored,
  };
};

test("SPA rota değişimi: çalışan tur durur, cancelledRun token'ı yazılır, panel gizlenir", () => {
  const h = loadEvents({ profileToken: "tok1" });
  const syncRoute = h.timers[1]; // 1: üst alan denetimi, 2: rota senkronu
  h.location.pathname = "/feed/";
  syncRoute();

  assert.equal(h.context.runId, 5);
  assert.equal(h.s.status, "idle");
  assert.equal(h.s.msg, "Durduruldu");
  assert.equal(h.store.cancelledRun, "tok1"); // Durdur düğmesiyle aynı iptal güvencesi
  assert.equal(h.context.armed, false);
  assert.equal(h.context.scanned, false);
  assert.equal(h.host.style.display, "none");
  assert.equal(h.closed(), 1);

  // Aynı sayfaya dönüş: panel geri açılır, kayıtlı kişiler geri konur; tur/token aynen kalır.
  h.context.closeProfileTab = undefined; // profil sekmesi kapalıyken de dönüş güvenli (?.)
  h.location.pathname = "/mynetwork/grow/";
  syncRoute();
  assert.equal(h.host.style.display, "");
  assert.equal(h.restored(), 1);
  assert.equal(h.context.runId, 5);
  assert.equal(h.store.cancelledRun, "tok1");
});

test("pagehide: çalışan tur durur ve cancelledRun yazılır", () => {
  const h = loadEvents({ profileToken: "tokP" });
  assert.equal(typeof h.pageHandlers.pagehide, "function");
  h.pageHandlers.pagehide();

  assert.equal(h.context.runId, 5);
  assert.equal(h.s.status, "idle");
  assert.equal(h.store.cancelledRun, "tokP");
  assert.equal(h.context.armed, false);
  assert.equal(h.context.scanned, false);
  assert.equal(h.closed(), 1);
});

test("pagehide idle iken: tur numarası/token değişmez, yalnız profil sekmesi kapatılır", () => {
  const h = loadEvents({ status: "idle", profileToken: "tokIdle" });
  h.pageHandlers.pagehide();

  assert.equal(h.context.runId, 4); // çalışan tur yokken runId artmaz
  assert.equal(h.store.cancelledRun, undefined); // iptal yazılmaz
  assert.equal(h.context.armed, false);
  assert.equal(h.closed(), 1);
});

test("çalışırken mod tıklaması modu değiştirmez, durunca değiştirir", () => {
  const h = loadEvents({ status: "running" }); // s.dry=false (send)
  const scanBtn = { id: "", dataset: { mode: "scan" } };
  h.handlers.click({ target: { closest: () => scanBtn } });
  assert.equal(h.s.dry, false); // çalışan turda geçilemez
  assert.equal(h.store.dry, undefined);
  h.s.status = "idle";
  h.handlers.click({ target: { closest: () => scanBtn } });
  assert.equal(h.s.dry, true);
  assert.equal(h.store.dry, true);
});

test("Durdur düğmesi stopRun(): cancelledRun token'ı yazılır, durum idle olur", () => {
  const h = loadEvents({ profileToken: "tokBtn" });
  const goBtn = { id: "go", dataset: {} };
  h.handlers.click({ target: { closest: () => goBtn } });

  assert.equal(h.context.runId, 5);
  assert.equal(h.s.status, "idle");
  assert.equal(h.s.msg, "Durduruldu");
  assert.equal(h.store.cancelledRun, "tokBtn");
  assert.equal(h.closed(), 1);
});

// ---------- B) Ana sekme (core+people+send): rota değişiminden sonra bekleyen işlem ----------
const matchTok = (el, tok) =>
  tok === "button" ? el.tagName === "BUTTON"
  : tok === 'a[href*="/in/"]' ? el.tagName === "A" && (el.href || el.getAttribute?.("href") || "").includes("/in/")
  : tok === "a" ? el.tagName === "A"
  : tok === "[role=dialog]" || tok === "[role=alertdialog]" ? el.getAttribute("role") === tok.slice(6, -1)
  : tok.startsWith("[role=") ? el.getAttribute("role") === tok.slice(6, -1)
  : tok.startsWith(".") ? (el.getAttribute("class") || "").split(/\s+/).includes(tok.slice(1))
  : el.tagName === tok.toUpperCase();
const match = (el, sel) => sel.split(",").some((t) => matchTok(el, t.trim()));

class El {
  constructor(tag, { href = "", text = "", aria = "", role = "", display, innerText } = {}) {
    this.tagName = tag.toUpperCase();
    this.textContent = text;
    this.innerText = innerText ?? text;
    this.href = href;
    this._attrs = { "aria-label": aria, href };
    if (role) this._attrs.role = role;
    this.children = [];
    this.parentElement = null;
    this.isConnected = true;
    this.style = { cssText: "" };
    this.shadowRoot = null;
    this.disabled = false;
    this.clicked = 0;
    this._onClick = null;
    this._listeners = {};
    this._display = display;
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
  getBoundingClientRect() { return { top: 0, bottom: 10 }; }
  getClientRects() { return this._display === "none" ? [] : [{}]; }
  querySelectorAll(sel) {
    const out = [];
    const walk = (e) => { for (const c of e.children) { if (match(c, sel)) out.push(c); walk(c); } };
    walk(this);
    return out;
  }
  querySelector(sel) { return this.querySelectorAll(sel)[0] || null; }
}

const cardEl = ({ slug = "ali-yilmaz", name = "Ali Yılmaz" } = {}) => {
  const a = new El("a", { href: `https://www.linkedin.com/in/${slug}/?trk=x`, text: name });
  const b = new El("button", { aria: `Invite ${name} to connect`, text: "Connect" });
  const el = new El("div", { innerText: `${name}\n3 mutual connections` }).append(a, new El("div").append(b));
  return { el, a, b };
};

const loadMain = ({ onRefresh, onSleep40 } = {}) => {
  const store = { sent: [] };
  const body = new El("body");
  const document = {
    body,
    documentElement: { scrollHeight: 100 },
    querySelectorAll: (sel) => body.querySelectorAll(sel),
    querySelector: (sel) => (sel === "#interop-outlet" ? null : body.querySelector(sel)),
    getElementById: () => null,
    createElement: (tag) => new El(tag),
  };
  const loc = { pathname: "/mynetwork/grow/", href: "https://www.linkedin.com/mynetwork/grow/" };
  const s = { min: 1, cap: 15, today: 0, week: 0, dry: false, status: "idle", msg: "", seen: 0, found: 0 };
  const chrome = {
    storage: {
      local: {
        get: async (k) => (Array.isArray(k) ? Object.fromEntries(k.map((x) => [x, store[x]])) : { [k]: store[k] }),
        set: async (o) => { Object.assign(store, o); },
        remove: async (k) => { for (const x of [].concat(k)) delete store[x]; },
      },
      onChanged: { addListener() {} },
    },
    runtime: { sendMessage: async (m) => (m.type === "openProfile" ? { tabId: 7 } : { ok: true }) },
  };
  const setTimeoutFake = (fn, ms, ...a) => {
    if (ms === 40) onSleep40?.(loc);
    return setTimeout(fn, Math.max(1, Math.round((ms || 0) * 0.1)), ...a);
  };
  const ctx = {
    document, MutationObserver: class { observe() {} }, URL, console, chrome,
    location: loc, s,
    set: (o) => Object.assign(s, o), refresh: async () => { onRefresh?.(loc); },
    profileToken: null, runId: 0,
    getComputedStyle: (el) => ({ display: el._display || "block", visibility: "visible" }),
    setTimeout: setTimeoutFake, clearTimeout,
    window: { open() {} },
  };
  ctx.alive = (id) => id === ctx.runId && s.status === "running"; // panel.js'teki alive'ın aynısı
  const api = vm.runInNewContext(mainCombined, ctx);
  api.setBoxGrid(new El("div"));
  return { api, store, body, loc, s, ctx };
};

test("run(): gate beklerken rota değişirse bekleyen davet gönderilmez", async () => {
  const h = loadMain({ onRefresh: (loc) => { loc.pathname = "/feed/"; } }); // gate tam bu arada sayfa değişir
  const page = cardEl();
  h.body.append(page.el);
  const clone = cardEl();
  const entry = { clone: clone.el, src: page.b, url: HEDEF, sent: false };
  h.api.addEntry(entry, 3);
  assert.equal(h.api.marks.length, 1);
  assert.equal(page.b.clicked, 0);

  await h.api.run();

  assert.equal(page.b.clicked, 0); // Bağlan'a hiç basılmadı: yeni davet gitmedi
  assert.equal(entry.sent, false);
  assert.deepEqual(h.store.sent, []); // sayaç artmadı
});

test("wire(): elle tıklanan kopyada Bağlan sonrası rota değişirse 'Not olmadan gönder'e basılmaz", async () => {
  let flipped = false;
  const h = loadMain({
    onSleep40: (loc) => { if (!flipped) { flipped = true; loc.pathname = "/feed/"; } }, // Bağlan ile pencere onayı arasında ayrıl
  });
  const page = cardEl();
  const sendBtn = new El("button", { aria: "Not olmadan gönder", text: "Not olmadan gönder" });
  const dialog = new El("div", { role: "dialog", aria: "Davetinize not eklensin mi?", display: "none" }).append(sendBtn);
  h.body.append(page.el, dialog);
  page.b._onClick = () => { dialog._display = "block"; };
  sendBtn._onClick = () => { page.b.innerText = "Beklemede"; page.b.textContent = "Beklemede"; };

  const clone = cardEl();
  const entry = { clone: clone.el, src: page.b, url: HEDEF, sent: false };
  h.api.addEntry(entry, 3);
  const evt = { preventDefault() {}, stopImmediatePropagation() {} };
  await clone.b._listeners.click(evt);

  assert.equal(page.b.clicked, 1); // Bağlan'a basıldı (sayfa hâlâ öneri sayfasıydı)
  assert.equal(sendBtn.clicked, 0); // ama rota değişince onay gönder'e basılmadı: davet gitmedi
  assert.equal(entry.sent, false);
  assert.equal(clone.b.textContent, "Tekrar dene"); // iptal sonucu: belirsiz sayılmaz, yeniden denenebilir
  assert.deepEqual(h.store.sent, []);
  assert.equal(entry.feedback, undefined); // iptal, karta hata metni yazmaz
});

test("otomatik tur: doğrulanamayan davette hata nedeni kartta role=status ile görünür", async () => {
  const h = loadMain();
  const page = cardEl();
  h.body.append(page.el);
  const clone = cardEl();
  const entry = { clone: clone.el, src: page.b, url: HEDEF, sent: false };
  h.api.addEntry(entry, 3);
  h.api.setBox(new El("section")); // scanned yolunda run() üst alanı kaydırır
  h.api.setScanned(true); // tarama bitmiş sayılır: tur doğrudan gönderime gider
  page.b._onClick = () => {}; // tıklama etkisiz: Beklemede gelmez -> doğrulanamadı

  await h.api.run();

  assert.equal(page.b.clicked, 1);
  assert.equal(entry.sent, false);
  assert.equal(entry.uncertain, true);
  const fb = entry.clone.querySelectorAll("[role=status]");
  assert.equal(fb.length, 1);
  assert.equal(entry.feedback, fb[0]);
  assert.match(fb[0].textContent, /doğrulanamadı/);
  assert.equal(fb[0].hidden, false);
  assert.equal(clone.b.textContent, "Connect"); // kopya düğmesinin yazısı değişmez: neden ayrı metinde durur
  assert.match(h.s.msg, /doğrulanamadı/); // panel mesajı da korunur
  assert.deepEqual(h.store.sent, []); // sayaç artmadı
});
