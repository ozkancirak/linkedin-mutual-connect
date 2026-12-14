// Bağımlılıksız doğrudan autoProfile akış testleri: `node --test`
// src/core.js + src/send.js + src/profile.js'i sahte DOM/chrome ile yükler ve gerçek autoProfile()'i çağırır.
// Kapsam: başarı, aynı isimli yanlış adres, onay beklerken SPA geçişi, başlık kartı dışındaki yakın öneri.
const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");

const load2 = (name) => fs.readFileSync(path.join(__dirname, "..", "src", name), "utf8");
const combined = load2("core.js") + "\n" + load2("send.js") + "\n" + load2("profile.js") + "\n;({ autoProfile })";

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

const HEDEF = "https://www.linkedin.com/in/ali-yilmaz";
const BASKA = "https://www.linkedin.com/in/ali-yilmaz-baska-9";
const PKEY = "pendingConnect:/in/ali-yilmaz";
const RKEY = "connectResult:/in/ali-yilmaz";
const pkeyOf = (u) => "pendingConnect:" + new URL(u).pathname.toLowerCase();

// Profil sayfası: üst kart (section, h1+eylemler) ve aynı ortak sarmalayıcı div altında öneri bölümü (section)
const scene = ({ headerConnect = true, rec = false } = {}) => {
  const main = new El("main");
  main.innerText = "Ali Yılmaz\nMühendis";
  const h1 = new El("h1", { text: "Ali Yılmaz" });
  const connectBtn = new El("button", { text: "Connect", aria: "Invite Ali Yılmaz to connect", top: 100 });
  const msgBtn = new El("button", { text: "Mesaj", top: 100 });
  const headerSection = new El("section").append(new El("div").append(h1, new El("div").append(headerConnect ? connectBtn : msgBtn)));
  const layoutKids = [headerSection];
  let recBtn = null;
  if (rec) {
    recBtn = new El("button", { text: "Connect", aria: "Invite Veli Kaya to connect", top: 150 });
    const recSection = new El("section").append(new El("div").append(new El("h2", { text: "Bunları da görüntüleyenler" }), recBtn));
    layoutKids.push(recSection);
  }
  main.append(new El("div").append(...layoutKids));
  const sendBtn = new El("button", { text: "Not olmadan gönder" });
  const dialog = new El("div", { role: "dialog", aria: "Davetinize not eklensin mi?", display: "none" }).append(sendBtn);
  const body = new El("body").append(main, dialog);
  return { body, main, dialog, connectBtn, msgBtn, recBtn, sendBtn };
};

const loadProfile = (sc, { href = HEDEF, pending } = {}) => {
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
  const store = { sent: [], people: { [HEDEF]: { n: 3, t: Date.now(), sent: false } } };
  if (pending) store[pkeyOf(pending.url)] = pending;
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
  const loc = { href, origin: "https://www.linkedin.com", pathname: new URL(href).pathname };
  // Beklemeleri hızlandır (gerçek eşzamanlılık korunur); SPA testi kendi zamanlayıcısını gerçek ölçekte kurar
  const fastTimeout = (fn, ms, ...a) => setTimeout(fn, Math.max(1, Math.round((ms || 0) * 0.1)), ...a);
  const api = vm.runInNewContext(combined, {
    document, location: loc, chrome, URL, console, scrollY: 0,
    window: { close() {} }, addEventListener: () => {},
    onGrow: () => true, s: {}, moveTo: () => {}, render: () => {}, refresh: async () => {}, restoreWhenReady: () => {},
    cache: {}, byUrl: new Map(),
    getComputedStyle: (el) => ({ display: el._display || "block", visibility: "visible" }),
    setTimeout: fastTimeout, clearTimeout,
  });
  return { autoProfile: api.autoProfile, store, loc };
};

test("autoProfile başarı: üst kart Bağlan + notsuz gönder, öneri düğmesi tıklanmaz", async () => {
  const sc = scene({ headerConnect: true, rec: true });
  sc.connectBtn._onClick = () => { sc.dialog._display = "block"; };
  // Onay: notsuz gönder sonrası ÜST karttaki düğme Beklemede/Pending'e döner (tıklama tek başına yetmez)
  sc.sendBtn._onClick = () => { sc.connectBtn.innerText = "Beklemede"; sc.connectBtn.textContent = "Beklemede"; };
  const { autoProfile, store } = loadProfile(sc, { pending: { url: HEDEF, t: Date.now(), auto: true } });
  await autoProfile();
  assert.equal(sc.connectBtn.clicked, 1);
  assert.equal(sc.recBtn.clicked, 0);
  assert.equal(sc.sendBtn.clicked, 1);
  assert.equal(store[PKEY], undefined); // tek kullanımlık kayıt tüketildi
  assert.deepEqual(store[RKEY].url, HEDEF);
  assert.equal(store[RKEY].ok, true);
  assert.equal(store.people[HEDEF].sent, true);
  assert.equal(store.sent.length, 1);
});

test("aynı isimli yanlış adreste hiçbir şey tıklanmaz (ad eşleşmesi yedek değil)", async () => {
  const sc = scene({ headerConnect: true, rec: true }); // h1 hâlâ "Ali Yılmaz"
  const { autoProfile, store } = loadProfile(sc, {
    href: BASKA,
    pending: { url: HEDEF, name: "Ali Yılmaz", t: Date.now(), auto: true },
  });
  await autoProfile();
  assert.equal(sc.connectBtn.clicked, 0);
  assert.equal(sc.recBtn.clicked, 0);
  assert.equal(sc.sendBtn.clicked, 0);
  assert.equal(store[RKEY], undefined);
  assert.equal(store[PKEY].url, HEDEF); // yanlış sekme kaydı tüketmez
});

test("onay beklerken SPA geçişi: yeni sayfanın 'beklemede' yazısı başarı sayılmaz, ek tıklama yok", async () => {
  const sc = scene({ headerConnect: true, rec: true });
  const { autoProfile, store, loc } = loadProfile(sc, { pending: { url: HEDEF, t: Date.now(), auto: true } });
  sc.connectBtn._onClick = () => {
    setTimeout(() => { // gerçek ölçek: hızlandırılmış beklemeler sürerken (~140ms) profil değişir
      loc.href = "https://www.linkedin.com/in/veli-kaya";
      sc.main.innerText = "Veli Kaya\nPending";
    }, 22);
  };
  await autoProfile();
  assert.equal(loc.href, "https://www.linkedin.com/in/veli-kaya");
  assert.equal(sc.connectBtn.clicked, 1); // yalnızca geçişten önceki ilk deneme
  assert.equal(sc.recBtn.clicked, 0);
  assert.equal(sc.sendBtn.clicked, 0);
  assert.equal(store[RKEY].ok, false);
  assert.equal(store.people[HEDEF].sent, false);
  assert.equal(store.sent.length, 0);
});

test("başlık kartında Bağlan yoksa yakındaki öneri düğmesi tıklanmaz", async () => {
  const sc = scene({ headerConnect: false, rec: true }); // üst kartta yalnız Mesaj; öneri düğmesi 150px'te (<800)
  const { autoProfile, store } = loadProfile(sc, { pending: { url: HEDEF, t: Date.now(), auto: true } });
  await autoProfile();
  assert.equal(sc.msgBtn.clicked, 0);
  assert.equal(sc.recBtn.clicked, 0);
  assert.equal(sc.sendBtn.clicked, 0);
  assert.equal(store[RKEY].ok, false);
  assert.equal(store.people[HEDEF].sent, false);
});

const pendingBtn = (el) => { el.innerText = "Beklemede"; el.textContent = "Beklemede"; el._attrs["aria-label"] = "Beklemede"; };

test("autoProfile doğrulanamadı: notsuz gönder tıklansa da üst kart Beklemede olmazsa sayılmaz, ikinci tıklama yok", async () => {
  const sc = scene({ headerConnect: true, rec: true });
  sc.connectBtn._onClick = () => { sc.dialog._display = "block"; };
  // sendBtn'e bilerek hiçbir geçiş bağlanmıyor: Beklemede görülmeden onay yok
  const { autoProfile, store } = loadProfile(sc, { pending: { url: HEDEF, t: Date.now(), auto: true } });
  await autoProfile();
  assert.equal(sc.connectBtn.clicked, 1); // tek Bağlan tıklaması, yeniden deneme yok
  assert.equal(sc.sendBtn.clicked, 1); // tek gönder tıklaması
  assert.equal(sc.recBtn.clicked, 0);
  assert.equal(store[RKEY].ok, false);
  assert.equal(store[RKEY].uncertain, true);
  assert.match(store[RKEY].why, /doğrulanamadı/);
  assert.match(store[RKEY].why, /yeniden denenmedi/);
  assert.equal(store.people[HEDEF].sent, false);
  assert.equal(store.sent.length, 0); // sayaç artırılmadı
});

test("autoProfile önceden bekleyen davet yeni gönderim sayılmaz (tıklama yok)", async () => {
  const sc = scene({ headerConnect: true, rec: false });
  pendingBtn(sc.connectBtn); // üst kartta düğme zaten Beklemede
  const { autoProfile, store } = loadProfile(sc, { pending: { url: HEDEF, t: Date.now(), auto: true } });
  await autoProfile();
  assert.equal(sc.connectBtn.clicked, 0);
  assert.equal(sc.sendBtn.clicked, 0);
  assert.equal(store[RKEY].ok, false);
  assert.equal(store[RKEY].preexisting, true);
  assert.equal(store.people[HEDEF].sent, false);
  assert.equal(store.sent.length, 0);
});

test("autoProfile ilgisiz öneri kartındaki Beklemede ne onay ne önceden-var sayılır", async () => {
  const sc = scene({ headerConnect: true, rec: true });
  pendingBtn(sc.recBtn); // başka kişinin kartındaki Beklemede: eski genel metin taraması bunu başarı sayardı
  sc.connectBtn._onClick = () => { sc.dialog._display = "block"; };
  sc.sendBtn._onClick = () => pendingBtn(sc.connectBtn);
  const { autoProfile, store } = loadProfile(sc, { pending: { url: HEDEF, t: Date.now(), auto: true } });
  await autoProfile();
  assert.equal(sc.connectBtn.clicked, 1);
  assert.equal(sc.recBtn.clicked, 0);
  assert.equal(sc.sendBtn.clicked, 1);
  assert.equal(store[RKEY].ok, true);
  assert.equal(store.people[HEDEF].sent, true);
  assert.equal(store.sent.length, 1);
});

test("autoProfile ilgisiz Beklemede varken hedef doğrulanmazsa belirsizdir, sayaç artmaz", async () => {
  const sc = scene({ headerConnect: true, rec: true });
  pendingBtn(sc.recBtn);
  // Bağlan tıklaması hiçbir şey yapmıyor: ne pencere ne üst kartta Beklemede
  const { autoProfile, store } = loadProfile(sc, { pending: { url: HEDEF, t: Date.now(), auto: true } });
  await autoProfile();
  assert.equal(sc.connectBtn.clicked, 1); // tek tıklama, çoğaltma yok
  assert.equal(sc.recBtn.clicked, 0);
  assert.equal(sc.sendBtn.clicked, 0);
  assert.equal(store[RKEY].ok, false);
  assert.equal(store[RKEY].uncertain, true);
  assert.equal(store.people[HEDEF].sent, false);
  assert.equal(store.sent.length, 0);
});

test("autoProfile penceresiz doğrudan Beklemede geçişi onaydır (tek tıklama)", async () => {
  const sc = scene({ headerConnect: true, rec: false });
  sc.connectBtn._onClick = () => pendingBtn(sc.connectBtn);
  const { autoProfile, store } = loadProfile(sc, { pending: { url: HEDEF, t: Date.now(), auto: true } });
  await autoProfile();
  assert.equal(sc.connectBtn.clicked, 1);
  assert.equal(sc.sendBtn.clicked, 0);
  assert.equal(store[RKEY].ok, true);
  assert.equal(store.people[HEDEF].sent, true);
  assert.equal(store.sent.length, 1);
});
