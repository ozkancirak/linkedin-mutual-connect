// Bağımlılıksız Durdur (iptal) regresyon testleri: `node --test`
// Senaryolar: tıklama öncesi durdur, Bağlan ile pencere onayı arasında durdur, onaylanmış gönderimin
// durdurma anında korunması, profil yolu (sekme açmadan önce / sonuç beklerken / profil sekmesinde),
// hızlı yeniden başlatma (eski tur yeniyi zehirlemez) ve elle açılan profil işinin etkilenmemesi.
// Beklemeler gerçek süreyle değil, sayaç/tetik tabanlı sahte zamanlayıcıyla deterministik sürülür.
const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");

const load2 = (name) => fs.readFileSync(path.join(__dirname, "..", "src", name), "utf8");
const HEDEF = "https://www.linkedin.com/in/ali-yilmaz";
const PKEY = "pendingConnect:/in/ali-yilmaz";
const RKEY = "connectResult:/in/ali-yilmaz";
const LIMIT_RE = /invitation limit|weekly invitation|davet (sınırı|limiti)|haftalık davet/i;

// ---------- A) sendOne: sahte sleep ile deterministik durdurma anları ----------
const sendSrc = load2("send.js");

const makeDocA = (state) => ({
  querySelectorAll: (sel) => (sel.includes("dialog") ? [...state.dialogs] : []),
  querySelector: () => null,
  getElementById: () => null,
  body: { children: [] },
});

// Bir faz: Bağlan düğmesi + davet penceresi. Bağlan basınca pencere görünür, gönder basınca düğme Beklemede olur.
const phase = (state, onSend) => {
  const btn = {
    _aria: "Invite Ali Yılmaz to connect",
    innerText: "Connect",
    textContent: "Connect",
    disabled: false,
    isConnected: true,
    clicked: 0,
    getAttribute(n) { return n === "aria-label" ? this._aria : null; },
    getClientRects: () => [{}],
  };
  const sendBtn = {
    _fn: null,
    innerText: "Not olmadan gönder",
    textContent: "Not olmadan gönder",
    disabled: false,
    clicked: 0,
    getAttribute: (n) => (n === "aria-label" ? "Not olmadan gönder" : null),
    click() { this.clicked++; this._fn?.(); },
    getClientRects: () => [{}],
  };
  const dialog = {
    _display: "none",
    innerText: "",
    textContent: "",
    getAttribute: (n) => (n === "aria-label" ? "Davetinize not eklensin mi?" : null),
    getRootNode: () => ({ getElementById: () => null }),
    getClientRects: () => [{}],
    querySelectorAll: (sel) => (sel.includes("button") ? [sendBtn] : []),
    querySelector: () => null,
  };
  btn.click = () => { btn.clicked++; dialog._display = "block"; };
  sendBtn._fn = () => {
    btn.innerText = "Beklemede"; btn.textContent = "Beklemede"; btn._aria = "Beklemede";
    onSend?.();
  };
  state.dialogs = [dialog];
  return { btn, sendBtn, dialog };
};

const loadSendOne = ({ onSleep } = {}) => {
  const state = { dialogs: [] };
  const api = vm.runInNewContext(sendSrc + "\n;({ sendOne })", {
    document: makeDocA(state),
    console,
    sleep: async () => { onSleep?.(); },
    cardOf: () => null,
    LIMIT: LIMIT_RE,
    getComputedStyle: (el) => ({ display: el._display || "block", visibility: "visible" }),
  });
  return { sendOne: api.sendOne, state };
};

test("Durdur tıklama öncesi: Bağlan basılmaz, sonuç iptal (belirsiz değil)", async () => {
  const { sendOne, state } = loadSendOne();
  const { btn, sendBtn } = phase(state);
  const r = await sendOne(btn, 200, () => false);
  assert.equal(btn.clicked, 0);
  assert.equal(sendBtn.clicked, 0);
  assert.equal(r.ok, false);
  assert.equal(r.cancelled, true);
  assert.equal(r.uncertain, undefined);
});

test("Durdur Bağlan ile pencere onayı arasında: gönder'e basılmaz, davet gönderilmedi sayılır", async () => {
  let aliveFlag = true;
  const { sendOne, state } = loadSendOne({ onSleep: () => { aliveFlag = false; } }); // ilk beklemede Durdur
  const { btn, sendBtn } = phase(state);
  const r = await sendOne(btn, 200, () => aliveFlag);
  assert.equal(btn.clicked, 1); // Bağlan'a basıldı
  assert.equal(sendBtn.clicked, 0); // ama onay penceresine basılmadı
  assert.equal(r.cancelled, true);
  assert.equal(r.ok, false);
});

test("gönder'e basıldıktan sonra Durdur: onaylanan davet korunur (iptal, onayı geri almaz)", async () => {
  let aliveFlag = true;
  const { sendOne, state } = loadSendOne();
  const { btn, sendBtn } = phase(state, () => { aliveFlag = false; }); // gönder anında Durdur
  const r = await sendOne(btn, 200, () => aliveFlag);
  assert.equal(btn.clicked, 1);
  assert.equal(sendBtn.clicked, 1);
  assert.equal(r.ok, true); // Beklemede görüldü: çağıran taraf onaylı sayımı yine de yapar
});

test("hızlı yeniden başlatma: eski tur iptal olur, yeni tur aynı kişiyi güvenle gönderir", async () => {
  let rid = 1, sleeps = 0;
  const { sendOne, state } = loadSendOne({ onSleep: () => { if (++sleeps === 1) rid = 2; } }); // ilk beklemede yeniden başlat
  const p1 = phase(state);
  const r1 = await sendOne(p1.btn, 200, () => rid === 1);
  assert.equal(r1.cancelled, true);
  assert.equal(p1.btn.clicked, 1);
  assert.equal(p1.sendBtn.clicked, 0); // eski tur pencereyi onaylamadı
  const p2 = phase(state); // yeni tur: taze düğme/pencere
  const r2 = await sendOne(p2.btn, 200, () => rid === 2);
  assert.equal(r2.ok, true); // yeni tur eski iptalden etkilenmedi
  assert.equal(p2.btn.clicked, 1);
  assert.equal(p2.sendBtn.clicked, 1);
});

// ---------- B) viaProfile (ana sekme): sekme açmadan önce / sonuç beklerken durdur ----------
const coreSend = load2("core.js") + "\n" + load2("send.js") + "\n;({ viaProfile })";

const loadViaProfile = ({ onPendingSet, on250, onOpen } = {}) => {
  const store = {};
  const messages = [];
  const flags = { alive: true };
  const chrome = {
    storage: {
      local: {
        get: async (k) => (Array.isArray(k) ? Object.fromEntries(k.map((x) => [x, store[x]])) : { [k]: store[k] }),
        set: async (o) => { Object.assign(store, o); if (Object.keys(o).some((k) => k.startsWith("pendingConnect:"))) onPendingSet?.(flags); },
        remove: async (k) => { delete store[k]; },
      },
    },
    runtime: {
      sendMessage: async (m) => {
        messages.push(m);
        if (m.type === "openProfile") onOpen?.(store);
        return m.type === "openProfile" ? { tabId: 7 } : {};
      },
    },
  };
  // core'un sleep'i bu zamanlayıcıyı kullanır: 250ms'lik bekleme öncesi tetik deterministik anı verir
  const fakeTimeout = (fn, ms, ...a) => { if (ms === 250) on250?.(flags); return setTimeout(fn, 0, ...a); };
  const api = vm.runInNewContext(coreSend, {
    document: makeDocA({ dialogs: [] }),
    console, chrome, URL,
    alive: () => flags.alive,
    profileToken: null,
    getComputedStyle: (el) => ({ display: el._display || "block", visibility: "visible" }),
    setTimeout: fakeTimeout, clearTimeout,
  });
  return { viaProfile: api.viaProfile, store, messages, flags };
};

const profMark = () => ({ url: HEDEF, sent: false, clone: { querySelectorAll: () => [] } });

test("viaProfile: kayıt yazılırken Durdur -> sekme hiç açılmaz, kişi belirsiz işaretlenmez, kayıt temizlenir", async () => {
  const { viaProfile, store, messages } = loadViaProfile({ onPendingSet: (f) => { f.alive = false; } });
  const m = profMark();
  assert.equal(await viaProfile(m, 1), false);
  assert.equal(messages.filter((x) => x.type === "openProfile").length, 0);
  assert.equal(m.uncertain, undefined);
  assert.equal(store[PKEY], undefined);
});

test("viaProfile: sonuç beklerken Durdur -> belirsiz işaretlenmez, sekme kapatılır", async () => {
  const { viaProfile, messages } = loadViaProfile({ on250: (f) => { f.alive = false; } });
  const m = profMark();
  assert.equal(await viaProfile(m, 1), false);
  assert.equal(m.uncertain, undefined); // iptal belirsiz değildir: yeni tur yeniden deneyebilir
  assert.equal(m.preexisting, undefined);
  const closes = messages.filter((x) => x.type === "closeTab");
  assert.equal(closes.length, 1);
  assert.equal(closes[0].tabId, 7);
});

test("viaProfile: onaylı profil sonucu Durdur'a rağmen korunur (ok döner)", async () => {
  const { viaProfile } = loadViaProfile({
    onOpen: (store) => { store[RKEY] = { url: HEDEF, ok: true, t: Date.now() }; },
  });
  const m = profMark();
  assert.equal(await viaProfile(m, 1), true);
  assert.equal(m.uncertain, undefined);
});

// ---------- C) autoProfile (profil sekmesi): cancelledRun token'ı denetimi ----------
const matchTok = (el, tok) =>
  tok === "button" ? el.tagName === "BUTTON"
  : tok === "a" ? el.tagName === "A"
  : tok === "[role=menuitem]" ? el.getAttribute("role") === "menuitem"
  : tok === "[role=button]" ? el.getAttribute("role") === "button"
  : tok === "[role=dialog]" || tok === "[role=alertdialog]" ? el.getAttribute("role") === tok.slice(6, -1)
  : tok === "dialog[open]" ? el.tagName === "DIALOG"
  : tok.startsWith(".") ? (el.getAttribute("class") || "").split(/\s+/).includes(tok.slice(1))
  : el.tagName === tok.toUpperCase();

class El {
  constructor(tag, { text = "", aria = "", href = "", role = "", className = "", top = 0, display } = {}) {
    this.tagName = tag.toUpperCase();
    this.textContent = text;
    this.innerText = text;
    this.href = href;
    this._attrs = { "aria-label": aria, href };
    if (role) this._attrs.role = role;
    if (className) this._attrs.class = className;
    this.children = [];
    this.parentElement = null;
    this.isConnected = true;
    this.style = {};
    this.shadowRoot = null;
    this._top = top;
    this._display = display;
    this.clicked = 0;
    this._onClick = null;
  }
  append(...kids) { for (const k of kids) { k.parentElement = this; this.children.push(k); } return this; }
  getAttribute(n) { return this._attrs[n] ?? null; }
  contains(el) { for (let e = el; e; e = e.parentElement) if (e === this) return true; return false; }
  click() { this.clicked++; this._onClick?.(); }
  getBoundingClientRect() { return { top: this._top, bottom: this._top + 10 }; }
  getClientRects() { return this._display === "none" ? [] : [{}]; }
  querySelectorAll(sel) {
    const toks = sel.split(",").map((t) => t.trim());
    const out = [];
    const walk = (e) => { for (const c of e.children) { if (toks.some((t) => matchTok(c, t))) out.push(c); walk(c); } };
    walk(this);
    return out;
  }
  querySelector(sel) { return this.querySelectorAll(sel)[0] || null; }
}

const scene = () => {
  const main = new El("main");
  main.innerText = "Ali Yılmaz\nMühendis";
  const h1 = new El("h1", { text: "Ali Yılmaz" });
  const connectBtn = new El("button", { text: "Connect", aria: "Invite Ali Yılmaz to connect", top: 100 });
  const headerSection = new El("section").append(new El("div").append(h1, new El("div").append(connectBtn)));
  main.append(new El("div").append(headerSection));
  const sendBtn = new El("button", { text: "Not olmadan gönder" });
  const dialog = new El("div", { role: "dialog", aria: "Davetinize not eklensin mi?", display: "none" }).append(sendBtn);
  const body = new El("body").append(main, dialog);
  return { body, main, dialog, connectBtn, sendBtn };
};

const pendingBtn = (el) => { el.innerText = "Beklemede"; el.textContent = "Beklemede"; el._attrs["aria-label"] = "Beklemede"; };

const combinedC = load2("core.js") + "\n" + load2("send.js") + "\n" + load2("profile.js") + "\n;({ autoProfile })";

const loadAuto = (sc, { pending, cancelledRun } = {}) => {
  let toastEl = null;
  const document = {
    body: sc.body,
    createElement: (tag) => { toastEl = new El(tag); return toastEl; },
    getElementById: (id) => (toastEl?.id === id ? toastEl : null),
    querySelector: (sel) => (sel === "main" ? sc.main : null),
    querySelectorAll: (sel) => {
      const out = [];
      for (const tok of sel.split(",").map((t) => t.trim())) {
        if (tok.startsWith("main ")) out.push(...sc.main.querySelectorAll(tok.slice(5)));
        else out.push(...sc.body.querySelectorAll(tok));
      }
      return [...new Set(out)];
    },
  };
  const store = { cancelledRun, sent: [], people: { [HEDEF]: { n: 3, t: Date.now(), sent: false } } };
  if (pending) store["pendingConnect:" + new URL(pending.url).pathname.toLowerCase()] = pending;
  const chrome = {
    storage: {
      local: {
        get: async (k) => (Array.isArray(k) ? Object.fromEntries(k.map((x) => [x, store[x]])) : { [k]: store[k] }),
        set: async (o) => Object.assign(store, o),
        remove: async (k) => { delete store[k]; },
      },
      onChanged: { addListener() {} },
    },
    runtime: { sendMessage: async () => true },
  };
  const loc = { href: HEDEF, origin: "https://www.linkedin.com", pathname: "/in/ali-yilmaz" };
  const fastTimeout = (fn, ms, ...a) => setTimeout(fn, Math.max(1, Math.round((ms || 0) * 0.1)), ...a);
  const api = vm.runInNewContext(combinedC, {
    document, location: loc, chrome, URL, console, scrollY: 0,
    window: { close() {} }, addEventListener: () => {},
    onGrow: () => true, s: {}, moveTo: () => {}, render: () => {}, refresh: async () => {}, restoreWhenReady: () => {},
    cache: {}, byUrl: new Map(),
    getComputedStyle: (el) => ({ display: el._display || "block", visibility: "visible" }),
    setTimeout: fastTimeout, clearTimeout,
  });
  return { autoProfile: api.autoProfile, store };
};

const okScene = (sc) => {
  sc.connectBtn._onClick = () => { sc.dialog._display = "block"; };
  sc.sendBtn._onClick = () => pendingBtn(sc.connectBtn);
};

test("autoProfile: sekme yüklenirken Durdurulmuş iş -> hiç tıklama yok, sonuç iptal", async () => {
  const sc = scene();
  okScene(sc);
  const { autoProfile, store } = loadAuto(sc, {
    pending: { url: HEDEF, t: Date.now(), auto: true, run: "tok1" },
    cancelledRun: "tok1",
  });
  await autoProfile();
  assert.equal(sc.connectBtn.clicked, 0);
  assert.equal(sc.sendBtn.clicked, 0);
  assert.equal(store[RKEY].cancelled, true);
  assert.equal(store[RKEY].ok, false);
  assert.equal(store.sent.length, 0);
});

test("autoProfile: Bağlan sonrası, pencere onayı öncesi Durdur -> gönder'e basılmaz", async () => {
  const sc = scene();
  const { autoProfile, store } = loadAuto(sc, {
    pending: { url: HEDEF, t: Date.now(), auto: true, run: "tok1" },
  });
  sc.connectBtn._onClick = () => { sc.dialog._display = "block"; store.cancelledRun = "tok1"; }; // Durdur tam bu arada
  sc.sendBtn._onClick = () => pendingBtn(sc.connectBtn);
  await autoProfile();
  assert.equal(sc.connectBtn.clicked, 1);
  assert.equal(sc.sendBtn.clicked, 0);
  assert.equal(store[RKEY].cancelled, true);
  assert.equal(store[RKEY].ok, false);
  assert.equal(store.people[HEDEF].sent, false);
  assert.equal(store.sent.length, 0);
});

test("hızlı yeniden başlatma (profil): eski iptal token'ı yeni turun işini tutmaz", async () => {
  const sc = scene();
  okScene(sc);
  const { autoProfile, store } = loadAuto(sc, {
    pending: { url: HEDEF, t: Date.now(), auto: true, run: "tok2" },
    cancelledRun: "tok1", // eski turun iptali
  });
  await autoProfile();
  assert.equal(sc.connectBtn.clicked, 1);
  assert.equal(sc.sendBtn.clicked, 1);
  assert.equal(store[RKEY].ok, true);
  assert.equal(store.sent.length, 1);
});

test("elle açılan profil işi Durdur token'ından etkilenmez (run yok)", async () => {
  const sc = scene();
  okScene(sc);
  const { autoProfile, store } = loadAuto(sc, {
    pending: { url: HEDEF, t: Date.now() }, // elle tıklama: auto/run yok
    cancelledRun: "tok1",
  });
  await autoProfile();
  assert.equal(sc.connectBtn.clicked, 1);
  assert.equal(sc.sendBtn.clicked, 1);
  assert.equal(store[RKEY].ok, true);
  assert.equal(store.sent.length, 1);
});
