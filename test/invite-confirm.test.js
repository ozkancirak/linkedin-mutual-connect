// Bağımlılıksız regresyon testleri: davet ancak TAM hedef kişinin Beklemede/Pending geçişiyle onaylanır.
// src/core.js + src/people.js + src/send.js sahte DOM ile yüklenir; sendOne, manuel kopya tıklaması ve
// viaProfile profil yedeği gerçek akışlarıyla denenir (başarı / doğrulanamadı / önceden bekleyen /
// ilgisiz pending / limit / çoğaltma yok / sayaç doğruluğu).
const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");

const load2 = (name) => fs.readFileSync(path.join(__dirname, "..", "src", name), "utf8");
const combined = load2("core.js") + "\n" + load2("people.js") + "\n" + load2("send.js") +
  "\n;({ sendOne, viaProfile, addEntry, limitMsg, marks, byUrl, setBoxGrid: (el) => { boxGrid = el; } })";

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
  getClientRects() { return this._display === "none" ? [] : [{}]; }
  querySelectorAll(sel) {
    const out = [];
    const walk = (e) => { for (const c of e.children) { if (match(c, sel)) out.push(c); walk(c); } };
    walk(this);
    return out;
  }
  querySelector(sel) { return this.querySelectorAll(sel)[0] || null; }
}

const fastTimeout = (fn, ms, ...a) => setTimeout(fn, Math.max(1, Math.round((ms || 0) * 0.1)), ...a);

// Davet penceresi: gizli başlar, Bağlan tıklaması görünür yapar; gönder düğmesi ayrı taklit edilir
const inviteDialog = () => {
  const sendBtn = new El("button", { text: "Not olmadan gönder" });
  const dialog = new El("div", { role: "dialog", aria: "Davetinize not eklensin mi?", innerText: "Davetinize not eklensin mi?" }).append(sendBtn);
  dialog._display = "none";
  return { dialog, sendBtn };
};

// Öneri kartı: profil bağlantısı + tek Bağlan; yazısı ortak bağlantı içerir (cardOf için)
const card = ({ slug, name, aria = "", btnText = "Connect", extraBtns = [] }) => {
  const a = new El("a", { href: `https://www.linkedin.com/in/${slug}/?trk=x`, text: name });
  const b = new El("button", { aria, text: btnText });
  const el = new El("div", { innerText: `${name}\n3 mutual connections` }).append(a, new El("div").append(b, ...extraBtns));
  return { el, a, b };
};
const pending = (b) => { b.innerText = "Beklemede"; b.textContent = "Beklemede"; };
const HEDEF = "https://www.linkedin.com/in/ali-yilmaz";

const load = (...els) => {
  const body = new El("body").append(...els.map((e) => e.el ?? e));
  const document = {
    body,
    querySelectorAll: (sel) => body.querySelectorAll(sel),
    querySelector: () => null,
    getElementById: () => null,
    createElement: (tag) => new El(tag),
  };
  const store = { sent: [] };
  const opened = [];
  let resultToReport = { ok: true };
  const chrome = {
    storage: { local: {
      get: async (k) => (Array.isArray(k) ? Object.fromEntries(k.map((x) => [x, store[x]])) : { [k]: store[k] }),
      set: async (o) => Object.assign(store, o),
      remove: async (k) => { delete store[k]; },
    } },
    runtime: { sendMessage: async (msg) => {
      if (msg.type === "openProfile") { opened.push(msg.url); store["connectResult:" + new URL(msg.url).pathname] = { url: msg.url, ...resultToReport, t: Date.now() }; return { tabId: 7 }; }
      return true;
    } },
  };
  const api = vm.runInNewContext(combined, {
    document, MutationObserver: class { observe() {} }, URL, console, chrome,
    location: { pathname: "/mynetwork/", href: "https://www.linkedin.com/mynetwork/grow/" },
    alive: () => true, refresh: async () => {},
    getComputedStyle: (el) => ({ display: el._display || "block", visibility: "visible" }),
    setTimeout: fastTimeout, clearTimeout, window: { open: () => {} },
  });
  return { ...api, _store: store, _opened: opened, _report: (r) => { resultToReport = r; } };
};

test("sendOne başarı: doğrudan Beklemede geçişi onaydır, tek tıklama", async () => {
  const c = card({ slug: "ali-yilmaz", name: "Ali Yılmaz", aria: "Invite Ali Yılmaz to connect" });
  const { sendOne } = load(c, inviteDialog().dialog);
  c.b._onClick = () => pending(c.b);
  const r = await sendOne(c.b, 200);
  assert.equal(r.ok, true);
  assert.equal(c.b.clicked, 1);
});

test("sendOne başarı: 'Not olmadan gönder' sonrası Beklemede onaydır (her düğmeye tek basış)", async () => {
  const c = card({ slug: "ali-yilmaz", name: "Ali Yılmaz", aria: "Invite Ali Yılmaz to connect" });
  const { dialog, sendBtn } = inviteDialog();
  const { sendOne } = load(c, dialog);
  c.b._onClick = () => { dialog._display = "block"; };
  sendBtn._onClick = () => pending(c.b);
  const r = await sendOne(c.b, 200);
  assert.equal(r.ok, true);
  assert.equal(c.b.clicked, 1);
  assert.equal(sendBtn.clicked, 1);
});

test("sendOne doğrulanamadı: gönder basılsa da Beklemede yoksa onay değil, ikinci tıklama yok", async () => {
  const c = card({ slug: "ali-yilmaz", name: "Ali Yılmaz", aria: "Invite Ali Yılmaz to connect" });
  const { dialog, sendBtn } = inviteDialog();
  const { sendOne } = load(c, dialog);
  c.b._onClick = () => { dialog._display = "block"; };
  // sendBtn geçiş yapmıyor: düğme Bağlan olarak kalıyor
  const r = await sendOne(c.b, 200);
  assert.equal(r.ok, false);
  assert.equal(r.uncertain, true);
  assert.match(r.why, /doğrulanamadı/);
  assert.match(r.why, /yeniden denenmedi/);
  assert.equal(c.b.clicked, 1);
  assert.equal(sendBtn.clicked, 1);
});

test("sendOne doğrulanamadı: genel etiket değişimi ve kaybolan düğme onay değildir", async () => {
  const generic = card({ slug: "ali-yilmaz", name: "Ali Yılmaz", aria: "Invite Ali Yılmaz to connect" });
  const a = load(generic, inviteDialog().dialog);
  generic.b._onClick = () => { generic.b.innerText = "Mesaj"; generic.b.textContent = "Mesaj"; };
  const r1 = await a.sendOne(generic.b, 200);
  assert.equal(r1.ok, false);
  assert.equal(r1.uncertain, true);

  const gone = card({ slug: "ali-yilmaz", name: "Ali Yılmaz", aria: "Invite Ali Yılmaz to connect" });
  const bApi = load(gone, inviteDialog().dialog);
  gone.b._onClick = () => { gone.b.isConnected = false; };
  const r2 = await bApi.sendOne(gone.b, 200);
  assert.equal(r2.ok, false);
  assert.equal(r2.uncertain, true);
  assert.equal(gone.b.clicked, 1);
});

test("sendOne önceden bekleyen davet: tıklanmaz ve yeni gönderim sayılmaz", async () => {
  const c = card({ slug: "ali-yilmaz", name: "Ali Yılmaz", aria: "Invite Ali Yılmaz to connect" });
  pending(c.b); // tıklamadan önce zaten Beklemede
  const { sendOne } = load(c, inviteDialog().dialog);
  const r = await sendOne(c.b, 200);
  assert.equal(r.ok, false);
  assert.equal(r.preexisting, true);
  assert.match(r.why, /zaten var/);
  assert.equal(c.b.clicked, 0);
});

test("sendOne ilgisiz karttaki Beklemede onay değildir", async () => {
  const hedef = card({ slug: "ali-yilmaz", name: "Ali Yılmaz", aria: "Invite Ali Yılmaz to connect" });
  const diger = card({ slug: "veli-kaya", name: "Veli Kaya", aria: "Invite Veli Kaya to connect" });
  pending(diger.b);
  const { sendOne } = load(hedef, diger, inviteDialog().dialog);
  // hedef tıklaması hiçbir şey yapmıyor
  const r = await sendOne(hedef.b, 200);
  assert.equal(r.ok, false);
  assert.equal(r.uncertain, true);
  assert.equal(hedef.b.clicked, 1);
  assert.equal(diger.b.clicked, 0);
});

test("sendOne limit: limit yazısı limit olarak döner, onay sayılmaz", async () => {
  const c = card({ slug: "ali-yilmaz", name: "Ali Yılmaz", aria: "Invite Ali Yılmaz to connect" });
  const toast = new El("div", { className: "artdeco-toast-item", innerText: "You have reached your weekly invitation limit" });
  const { sendOne } = load(c, toast, inviteDialog().dialog);
  void c; // tıklama hiçbir şey yapmıyor; limit bildirimi geliyor
  const r = await sendOne(c.b, 200);
  assert.equal(r.ok, false);
  assert.equal(r.limit, true);
  assert.match(r.why, /invitation limit/i);
  assert.equal(c.b.clicked, 1);
});

// Manuel kopya akışı (wire): gerçek kartın düğmesi + kopya kaydı
const manualEnv = (docB_onClick) => {
  const doc = card({ slug: "ali-yilmaz", name: "Ali Yılmaz", aria: "Invite Ali Yılmaz to connect" });
  const clone = card({ slug: "ali-yilmaz", name: "Ali Yılmaz", aria: "Invite Ali Yılmaz to connect" });
  const api = load(doc, inviteDialog().dialog);
  api.setBoxGrid(new El("div"));
  const entry = { clone: clone.el, src: doc.b, url: HEDEF };
  api.addEntry(entry, 3);
  doc.b._onClick = docB_onClick(doc.b);
  return { ...api, doc, clone, entry, handler: clone.b._listeners.click };
};
const evt = { preventDefault() {}, stopImmediatePropagation() {} };

test("manuel kopya: Beklemede onayı sayacı bir artırır, ikinci tıklama göndermez", async () => {
  const { entry, clone, doc, handler, _store } = manualEnv((b) => () => pending(b));
  await handler(evt);
  assert.equal(doc.b.clicked, 1);
  assert.equal(entry.sent, true);
  assert.equal(_store.sent.length, 1);
  assert.equal(clone.b.textContent, "Gönderildi");
  assert.equal(clone.b.disabled, true);
  await handler(evt); // ikinci tıklama: gönderildi bayrağı engeller
  assert.equal(doc.b.clicked, 1);
  assert.equal(_store.sent.length, 1);
});

test("manuel kopya: doğrulanamadı ise sayaç artmaz, düğme kilitlenir ve tekrar gönderilmez", async () => {
  const { entry, clone, doc, handler, _store } = manualEnv(() => () => {}); // tıklama etkisiz
  await handler(evt);
  assert.equal(doc.b.clicked, 1);
  assert.ok(!entry.sent);
  assert.equal(entry.uncertain, true);
  assert.match(entry.why, /doğrulanamadı/);
  assert.equal(_store.sent.length, 0);
  assert.equal(clone.b.textContent, "Doğrulanamadı");
  assert.equal(clone.b.disabled, true);
  await handler(evt); // belirsiz gönderim tekrar denenmez
  assert.equal(doc.b.clicked, 1);
  assert.equal(_store.sent.length, 0);
});

test("manuel kopya: önceden bekleyen davet sayılmaz ve düğmeye basılmaz", async () => {
  const bekleyen = new El("button", { text: "Beklemede" });
  const doc = card({ slug: "ali-yilmaz", name: "Ali Yılmaz", aria: "Invite Ali Yılmaz to connect", extraBtns: [bekleyen] });
  const clone = card({ slug: "ali-yilmaz", name: "Ali Yılmaz", aria: "Invite Ali Yılmaz to connect" });
  const api = load(doc, inviteDialog().dialog);
  api.setBoxGrid(new El("div"));
  const entry = { clone: clone.el, src: doc.b, url: HEDEF };
  api.addEntry(entry, 3);
  await clone.b._listeners.click(evt);
  assert.equal(doc.b.clicked, 0); // aynı kartta Beklemede zaten var: sendOne tıklamadan döndü
  assert.ok(!entry.sent);
  assert.equal(entry.preexisting, true);
  assert.equal(api._store.sent.length, 0);
  assert.equal(clone.b.textContent, "Beklemede");
  assert.equal(clone.b.disabled, true);
});

test("viaProfile: belirsiz/önceden bekleyen kişi profil sekmesiyle yeniden denenmez", async () => {
  const c = card({ slug: "ali-yilmaz", name: "Ali Yılmaz", aria: "Invite Ali Yılmaz to connect" });
  const api = load(c);
  assert.equal(await api.viaProfile({ url: HEDEF, clone: c.el, uncertain: true }, 1), false);
  assert.equal(await api.viaProfile({ url: HEDEF, clone: c.el, preexisting: true }, 1), false);
  assert.deepEqual(api._opened, []); // sekme hiç açılmadı: çoğaltma yok
});

test("viaProfile: profil sonucu belirsizse bayrak işlenir, bir kez denenip bırakılır", async () => {
  const c = card({ slug: "ali-yilmaz", name: "Ali Yılmaz", aria: "Invite Ali Yılmaz to connect" });
  const api = load(c);
  api._report({ ok: false, uncertain: true, why: "Davet sonucu doğrulanamadı; sayaç artırılmadı" });
  const m = { url: HEDEF, clone: c.el };
  assert.equal(await api.viaProfile(m, 1), false);
  assert.equal(m.uncertain, true);
  assert.match(m.why, /doğrulanamadı/);
  assert.deepEqual(api._opened, [HEDEF]); // tek profil denemesi
  assert.equal(api._store.sent.length, 0); // sayaç viaProfile'dan artmaz
});

// --- Manuel gönderim limit kontrolü (wire): günlük s.cap / haftalık WEEK_CAP doluysa
// Bağlan'a basılmaz, profil sekmesi açılmaz, sayaç artmaz; kart + panel bildirir ---
const MID = new Date().setHours(0, 0, 0, 0);
const todaySeed = (n) => Array.from({ length: n }, (_, i) => MID + i * 1000); // bugün
const oldSeed = (n) => Array.from({ length: n }, (_, i) => MID - 864e5 + i * 1000); // dün: haftaya sayılır, bugüne sayılmaz

const limitEnv = ({ cap = 15, seedSent = [], withDoc = true } = {}) => {
  const doc = card({ slug: "ali-yilmaz", name: "Ali Yılmaz", aria: "Invite Ali Yılmaz to connect" });
  const clone = card({ slug: "ali-yilmaz", name: "Ali Yılmaz", aria: "Invite Ali Yılmaz to connect" });
  const body = new El("body").append(...(withDoc ? [doc.el] : []));
  const document = {
    body,
    querySelectorAll: (sel) => body.querySelectorAll(sel),
    querySelector: () => null,
    getElementById: () => null,
    createElement: (tag) => new El(tag),
  };
  const store = { sent: [...seedSent] };
  const opened = [];
  const panelMsgs = [];
  const s = { min: 1, cap, today: 0, week: 0, dry: false, status: "idle", msg: "" }; // sayaçlar bayat (0) başlar: handler refresh ile tazelemeli
  const chrome = {
    storage: { local: {
      get: async (k) => (Array.isArray(k) ? Object.fromEntries(k.map((x) => [x, store[x]])) : { [k]: store[k] }),
      set: async (o) => Object.assign(store, o),
      remove: async (k) => { delete store[k]; },
    } },
    runtime: { sendMessage: async () => true },
  };
  const api = vm.runInNewContext(combined, {
    document, MutationObserver: class { observe() {} }, URL, console, chrome,
    location: { pathname: "/mynetwork/", href: "https://www.linkedin.com/mynetwork/grow/" },
    alive: () => true, s,
    set: (o) => { panelMsgs.push(o); Object.assign(s, o); },
    refresh: async () => { // panel.js refresh()'in taklidi: sayaçları depodaki sent zamanlarından tazeler
      const now = Date.now();
      const wk = store.sent.filter((t) => now - t < 7 * 864e5);
      s.today = wk.filter((t) => t >= MID).length;
      s.week = wk.length;
    },
    getComputedStyle: (el) => ({ display: el._display || "block", visibility: "visible" }),
    setTimeout: fastTimeout, clearTimeout, window: { open: (u) => opened.push(u) },
  });
  api.setBoxGrid(new El("div"));
  const entry = { clone: clone.el, src: withDoc ? doc.b : null, url: HEDEF };
  api.addEntry(entry, 3);
  doc.b._onClick = () => pending(doc.b);
  return { ...api, doc, clone, entry, s, handler: clone.b._listeners.click, _store: store, _opened: opened, _panelMsgs: panelMsgs };
};
const noLimitMsg = (env) => !env._panelMsgs.some((m) => /limite ulaşıldı/.test(m.msg || ""));

test("limitMsg: günlük öncelikli, haftalık ikinci, altındaysa null", () => {
  const { limitMsg } = load(inviteDialog().dialog);
  assert.equal(limitMsg({ today: 15, cap: 15, week: 0 }), "Günlük limite ulaşıldı");
  assert.equal(limitMsg({ today: 20, cap: 15, week: 100 }), "Günlük limite ulaşıldı"); // ikisi de dolu: günlük önce
  assert.equal(limitMsg({ today: 0, cap: 15, week: 100 }), "Haftalık limite ulaşıldı");
  assert.equal(limitMsg({ today: 14, cap: 15, week: 99 }), null);
  assert.equal(limitMsg(null), null);
});

test("manuel kopya günlük limit doluyken: tıklama yok, sayaç artmaz, kart+panel bildirir, sonra yeniden denenebilir", async () => {
  const env = limitEnv({ cap: 2, seedSent: todaySeed(2) }); // bugün=2=cap, hafta=2
  await env.handler(evt);
  assert.equal(env.doc.b.clicked, 0); // gerçek Bağlan'a basılmadı
  assert.equal(env._store.sent.length, 2); // sayaç artmadı
  assert.ok(!env.entry.sent && !env.entry.uncertain && !env.entry.preexisting); // bayrak yok: yeniden denenebilir
  assert.equal(env.entry.busy, false);
  assert.equal(env.s.today, 2); // bayat 0, refresh ile tazelenmiş
  assert.match(env.entry.why, /Günlük limite ulaşıldı/);
  assert.equal(env.clone.b.textContent, "Limit doldu");
  assert.match(env.clone.b.title, /Günlük limite ulaşıldı/);
  assert.ok(!env.clone.b.disabled); // düğme kilitlenmedi: limit kalkınca yeniden denenebilir
  assert.match(env.entry.clone.style.boxShadow, /cc1016/);
  assert.ok(env._panelMsgs.some((m) => /Günlük limite ulaşıldı/.test(m.msg || "")));
  assert.deepEqual(env._opened, []);
  // Limit kalkınca (sayaç boşalınca) aynı düğme gönderime devam edebilmeli
  env._store.sent.length = 0;
  await env.handler(evt);
  assert.equal(env.doc.b.clicked, 1);
  assert.equal(env.entry.sent, true);
  assert.equal(env._store.sent.length, 1);
});

test("manuel kopya haftalık limit doluyken: tıklama yok, sayaç artmaz, kart+panel bildirir", async () => {
  const env = limitEnv({ cap: 15, seedSent: [...oldSeed(99), ...todaySeed(1)] }); // bugün=1<cap, hafta=100=WEEK_CAP
  await env.handler(evt);
  assert.equal(env.doc.b.clicked, 0);
  assert.equal(env._store.sent.length, 100);
  assert.ok(!env.entry.sent && !env.entry.uncertain && !env.entry.preexisting);
  assert.equal(env.entry.busy, false);
  assert.equal(env.s.week, 100);
  assert.match(env.entry.why, /Haftalık limite ulaşıldı/);
  assert.equal(env.clone.b.textContent, "Limit doldu");
  assert.match(env.clone.b.title, /Haftalık limite ulaşıldı/);
  assert.ok(env._panelMsgs.some((m) => /Haftalık limite ulaşıldı/.test(m.msg || "")));
  assert.deepEqual(env._opened, []);
});

test("manuel kopya iki limit de doluyken günlük mesajını verir", async () => {
  const env = limitEnv({ cap: 1, seedSent: [...oldSeed(99), ...todaySeed(1)] }); // bugün=1=cap ve hafta=100
  await env.handler(evt);
  assert.equal(env.doc.b.clicked, 0);
  assert.match(env.entry.why, /Günlük limite ulaşıldı/);
  assert.doesNotMatch(env.entry.why, /Haftalık/);
});

test("manuel kopya günlük limit doluyken profil sekmesi de açmaz", async () => {
  const env = limitEnv({ cap: 2, seedSent: todaySeed(2), withDoc: false }); // gerçek kart sayfada yok: yol profil sekmesi olurdu
  await env.handler(evt);
  assert.deepEqual(env._opened, []); // window.open çağrılmadı
  assert.equal(Object.keys(env._store).some((k) => k.startsWith("pendingConnect:")), false); // pending kaydı da yazılmadı
  assert.equal(env.doc.b.clicked, 0);
  assert.equal(env._store.sent.length, 2);
  assert.match(env.entry.why, /Günlük limite ulaşıldı/);
});

test("manuel kopya haftalık limit doluyken profil sekmesi de açmaz", async () => {
  const env = limitEnv({ cap: 15, seedSent: [...oldSeed(99), ...todaySeed(1)], withDoc: false });
  await env.handler(evt);
  assert.deepEqual(env._opened, []);
  assert.equal(Object.keys(env._store).some((k) => k.startsWith("pendingConnect:")), false);
  assert.equal(env._store.sent.length, 100);
  assert.match(env.entry.why, /Haftalık limite ulaşıldı/);
});

test("manuel kopya iki limitin de altındayken aynı sekmede gönderir", async () => {
  const env = limitEnv({ cap: 15, seedSent: todaySeed(1) }); // bugün=1, hafta=1
  await env.handler(evt);
  assert.equal(env.doc.b.clicked, 1);
  assert.equal(env.entry.sent, true);
  assert.equal(env._store.sent.length, 2); // sayaç bir arttı
  assert.equal(env.clone.b.textContent, "Gönderildi");
  assert.ok(noLimitMsg(env));
  assert.deepEqual(env._opened, []);
});

test("manuel kopya iki limitin de altındayken profil sekmesi açar", async () => {
  const env = limitEnv({ cap: 15, seedSent: todaySeed(1), withDoc: false });
  await env.handler(evt);
  assert.deepEqual(env._opened, [HEDEF]);
  assert.equal(env._store["pendingConnect:/in/ali-yilmaz"].url, HEDEF);
  assert.equal(env.doc.b.clicked, 0);
  assert.equal(env._store.sent.length, 1); // sekme açılınca sayı artmaz; gönderim profil sekmesinde sayılır
  assert.equal(env.entry.busy, false);
  assert.ok(noLimitMsg(env));
});

// --- Kartta davet hatası gösterimi (manuel tıklama): neden role=status ile kartta, düğme durumu korunur ---
const cardFeedback = (entry) => entry.clone.querySelectorAll("[role=status]");

test("manuel kopya: doğrulanamazsa hata nedeni kartta görünür, düğme 'Doğrulanamadı' kalır", async () => {
  const { entry, clone, handler } = manualEnv(() => () => {}); // tıklama etkisiz: Beklemede gelmez
  await handler(evt);
  const fb = cardFeedback(entry);
  assert.equal(fb.length, 1);
  assert.equal(entry.feedback, fb[0]);
  assert.match(fb[0].textContent, /doğrulanamadı/);
  assert.equal(fb[0].hidden, false);
  assert.equal(clone.b.textContent, "Doğrulanamadı"); // mevcut düğme durumu korunur
  assert.equal(clone.b.disabled, true);
});

test("manuel kopya: limit nedeni kartta görünür; limit kalkıp gönderim onaylanınca hata metni temizlenir", async () => {
  const env = limitEnv({ cap: 2, seedSent: todaySeed(2) }); // bugün=2=cap
  await env.handler(evt);
  let fb = cardFeedback(env.entry);
  assert.equal(fb.length, 1);
  assert.equal(fb[0].textContent, "Günlük limite ulaşıldı");
  assert.equal(env.clone.b.textContent, "Limit doldu"); // mevcut düğme durumu korunur
  assert.ok(!env.clone.b.disabled);

  env._store.sent.length = 0; // limit kalktı: aynı düğme yeniden denenir
  await env.handler(evt);
  assert.equal(env.entry.sent, true);
  fb = cardFeedback(env.entry);
  assert.equal(fb.length, 0); // başarıda/yeni denemede hata metni temizlendi
  assert.equal(env.entry.feedback, undefined);
  assert.equal(env.clone.b.textContent, "Gönderildi");
});

test("manuel kopya: önceden bekleyen davette neden kartta görünür, düğme 'Beklemede' kalır", async () => {
  const bekleyen = new El("button", { text: "Beklemede" });
  const doc = card({ slug: "ali-yilmaz", name: "Ali Yılmaz", aria: "Invite Ali Yılmaz to connect", extraBtns: [bekleyen] });
  const clone = card({ slug: "ali-yilmaz", name: "Ali Yılmaz", aria: "Invite Ali Yılmaz to connect" });
  const api = load(doc, inviteDialog().dialog);
  api.setBoxGrid(new El("div"));
  const entry = { clone: clone.el, src: doc.b, url: HEDEF };
  api.addEntry(entry, 3);
  await clone.b._listeners.click(evt);
  const fb = cardFeedback(entry);
  assert.equal(fb.length, 1);
  assert.match(fb[0].textContent, /zaten var/);
  assert.equal(clone.b.textContent, "Beklemede"); // mevcut düğme durumu korunur
  assert.equal(clone.b.disabled, true);
  assert.doesNotMatch(entry.clone.style.boxShadow || "", /cc1016/); // Beklemede hâli kırmızı çerçeveyi temizler
});

test("manuel kopya: LinkedIn limit bildirimi kartta görünür; bildirim kalkınca yeniden deneme hatayı temizler", async () => {
  const doc = card({ slug: "ali-yilmaz", name: "Ali Yılmaz", aria: "Invite Ali Yılmaz to connect" });
  const clone = card({ slug: "ali-yilmaz", name: "Ali Yılmaz", aria: "Invite Ali Yılmaz to connect" });
  const toast = new El("div", { className: "artdeco-toast-item", innerText: "You have reached your weekly invitation limit" });
  const api = load(doc, toast, inviteDialog().dialog);
  api.setBoxGrid(new El("div"));
  const entry = { clone: clone.el, src: doc.b, url: HEDEF };
  api.addEntry(entry, 3);
  let mode = "noop";
  doc.b._onClick = () => { if (mode === "ok") pending(doc.b); };
  const handler = clone.b._listeners.click;

  await handler(evt);
  let fb = cardFeedback(entry);
  assert.equal(fb.length, 1);
  assert.match(fb[0].textContent, /invitation limit/i);
  assert.equal(clone.b.textContent, "Tekrar dene");
  assert.equal(entry.sent, undefined);
  assert.equal(api._store.sent.length, 0);

  toast.remove(); // bildirim kalktı: yeniden dene
  mode = "ok";
  await handler(evt);
  assert.equal(entry.sent, true);
  assert.equal(cardFeedback(entry).length, 0); // hata metni temizlendi
  assert.equal(clone.b.textContent, "Gönderildi");
  assert.equal(api._store.sent.length, 1);
});
