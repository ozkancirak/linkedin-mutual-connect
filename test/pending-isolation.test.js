// Bekleyen profil işlemlerinin izolasyonu: `node --test`
// pendingConnect tek küresel anahtar DEĞİL; her profil kendi anahtarında ("pendingConnect:<yol>") tutulur.
// Sonuç da öyle ("connectResult:<yol>"). İki sekme/manuel sekme aynı anda bekleyen iş taşırsa
// hiçbiri diğerini ezmez; her profil sekmesi yalnız kendi işini tüketir; iptal/temizlik ötekini bozmaz.
const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");

const load2 = (name) => fs.readFileSync(path.join(__dirname, "..", "src", name), "utf8");
const A = "https://www.linkedin.com/in/ali-yilmaz";
const B = "https://www.linkedin.com/in/veli-kaya";
const C = "https://www.linkedin.com/in/ucuncu-kisi";
const pkey = (u) => "pendingConnect:" + new URL(u).pathname.toLowerCase();
const rkey = (u) => "connectResult:" + new URL(u).pathname.toLowerCase();

const matchTok = (el, tok) =>
  tok === "button" ? el.tagName === "BUTTON"
  : tok === 'a[href*="/in/"]' ? el.tagName === "A" && (el.href || el.getAttribute?.("href") || "").includes("/in/")
  : tok === "a" ? el.tagName === "A"
  : tok === "[role=menuitem]" ? el.getAttribute("role") === "menuitem"
  : tok === "[role=button]" ? el.getAttribute("role") === "button"
  : tok === "[role=dialog]" || tok === "[role=alertdialog]" ? el.getAttribute("role") === tok.slice(6, -1)
  : tok === "dialog[open]" ? el.tagName === "DIALOG"
  : tok.startsWith(".") ? (el.getAttribute("class") || "").split(/\s+/).includes(tok.slice(1))
  : el.tagName === tok.toUpperCase();
const match = (el, sel) => sel.split(",").some((t) => matchTok(el, t.trim()));

class El {
  constructor(tag, { href = "", text = "", aria = "", role = "", className = "", top = 0, display, innerText } = {}) {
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
    this._top = top;
    this._display = display;
  }
  append(...kids) { for (const k of kids) { k.parentElement = this; this.children.push(k); } return this; }
  getAttribute(n) { return this._attrs[n] ?? null; }
  contains(el) { for (let e = el; e; e = e.parentElement) if (e === this) return true; return false; }
  click() { this.clicked++; this._onClick?.(); }
  addEventListener(type, fn) { this._listeners[type] = fn; }
  getBoundingClientRect() { return { top: this._top, bottom: this._top + 10 }; }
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
const getComputedStyle = (el) => ({ display: el._display || "block", visibility: "visible" });

// Paylaşılan depo: sekmeler arası tek gerçeklik bu nesne. get(null)/getKeys gerçek chrome gibi davranır.
const sharedChrome = (store, { onSet, onMsg } = {}) => ({
  storage: {
    local: {
      get: async (k) => (k === null ? { ...store } : Array.isArray(k) ? Object.fromEntries(k.map((x) => [x, store[x]])) : { [k]: store[k] }),
      getKeys: async () => Object.keys(store),
      set: async (o) => { Object.assign(store, o); onSet?.(o); },
      remove: async (k) => { for (const x of [].concat(k)) delete store[x]; },
    },
    onChanged: { addListener() {} },
  },
  runtime: {
    sendMessage: async (m) => { onMsg?.(m, store); return m.type === "openProfile" ? { tabId: 7 } : true; },
  },
});

// --- Profil sekmesi (core+send+profile), paylaşılan depoya bağlı ---
const profileCombined = load2("core.js") + "\n" + load2("send.js") + "\n" + load2("profile.js") + "\n;({ autoProfile })";
const profileScene = (name) => {
  const main = new El("main");
  main.innerText = name + "\nMühendis";
  const h1 = new El("h1", { text: name });
  const connectBtn = new El("button", { text: "Connect", aria: `Invite ${name} to connect`, top: 100 });
  const headerSection = new El("section").append(new El("div").append(h1, new El("div").append(connectBtn)));
  main.append(new El("div").append(headerSection));
  const sendBtn = new El("button", { text: "Not olmadan gönder" });
  const dialog = new El("div", { role: "dialog", aria: "Davetinize not eklensin mi?", display: "none" }).append(sendBtn);
  const body = new El("body").append(main, dialog);
  connectBtn._onClick = () => { dialog._display = "block"; };
  sendBtn._onClick = () => { connectBtn.innerText = "Beklemede"; connectBtn.textContent = "Beklemede"; };
  return { body, main, connectBtn, sendBtn };
};
const loadTab = (store, href, sc, hooks) => {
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
  const api = vm.runInNewContext(profileCombined, {
    document, location: { href, origin: "https://www.linkedin.com", pathname: new URL(href).pathname },
    chrome: sharedChrome(store, hooks), URL, console, scrollY: 0,
    window: { close() {} }, addEventListener: () => {},
    onGrow: () => true, s: {}, moveTo: () => {}, render: () => {}, refresh: async () => {}, restoreWhenReady: () => {},
    cache: {}, byUrl: new Map(), getComputedStyle, setTimeout: fastTimeout, clearTimeout,
  });
  return api.autoProfile;
};
const baseStore = () => ({
  sent: [],
  people: { [A]: { n: 3, t: Date.now(), sent: false }, [B]: { n: 3, t: Date.now(), sent: false } },
});

test("iki profil sekmesi: her biri yalnız kendi bekleyen işini tüketir; diğeri ezilmez, sonuçlar ayrı anahtarda", async () => {
  const store = baseStore();
  const jobA = { url: A, t: Date.now(), auto: true, run: "tokA" };
  const jobB = { url: B, t: Date.now(), auto: true, run: "tokB" };
  store[pkey(A)] = jobA;
  store[pkey(B)] = jobB;
  const scA = profileScene("Ali Yılmaz"), scB = profileScene("Veli Kaya");
  const runA = loadTab(store, A, scA), runB = loadTab(store, B, scB); // iki sekme de hazır, sırayla çalışır

  await runA();
  assert.equal(scA.connectBtn.clicked, 1);
  assert.equal(scA.sendBtn.clicked, 1);
  assert.equal(scB.connectBtn.clicked, 0); // B sekmesi A'nın işini tüketmedi
  assert.equal(store[pkey(A)], undefined); // A tüketildi (tek kullanımlık)
  assert.deepEqual(store[pkey(B)], jobB); // B kaydı aynen duruyor: ezilmedi
  assert.equal(store[rkey(A)].ok, true);
  assert.equal(store[rkey(A)].run, "tokA");
  assert.equal(store[rkey(B)], undefined); // B'nin sonucu A'nın anahtarına yazılmadı
  assert.equal(store.sent.length, 1);

  await runB();
  assert.equal(scB.connectBtn.clicked, 1);
  assert.equal(store[pkey(B)], undefined);
  assert.equal(store[rkey(B)].ok, true);
  assert.equal(store[rkey(B)].run, "tokB");
  assert.equal(store[rkey(A)].ok, true); // A sonucu B tarafından ezilmedi
  assert.equal(store.sent.length, 2);
  assert.equal(store.pendingConnect, undefined); // eski tek küresel anahtar hiç kullanılmadı
});

test("üçüncü sekme hiçbir bekleyen işi tüketmez; A ve B kayıtları aynen korunur", async () => {
  const store = baseStore();
  const jobA = { url: A, t: Date.now(), auto: true, run: "tokA" };
  const jobB = { url: B, t: Date.now() }; // elle açılan iş de aynı izolasyonda
  store[pkey(A)] = jobA;
  store[pkey(B)] = jobB;
  const scC = profileScene("Üçüncü Kişi");
  await loadTab(store, C, scC)();
  assert.equal(scC.connectBtn.clicked, 0);
  assert.equal(scC.sendBtn.clicked, 0);
  assert.deepEqual(store[pkey(A)], jobA);
  assert.deepEqual(store[pkey(B)], jobB);
  assert.equal(store[rkey(A)], undefined);
  assert.equal(store[rkey(B)], undefined);
  assert.equal(store[rkey(C)], undefined);
  assert.equal(store.sent.length, 0);
});

test("süresi dolmuş kendi kaydı tüketilmez ve temizlenir; taze başka iş ve bayat sonuç süpürülür", async () => {
  const store = baseStore();
  const jobB = { url: B, t: Date.now(), auto: true, run: "tokB" };
  store[pkey(A)] = { url: A, t: Date.now() - 120000, auto: true, run: "tokA" }; // 90 sn dolmuş
  store[pkey(B)] = jobB;
  store[rkey(A)] = { url: A, ok: true, t: Date.now() - 120000 }; // eski sonuç da bayat
  const scA = profileScene("Ali Yılmaz");
  await loadTab(store, A, scA)();
  assert.equal(scA.connectBtn.clicked, 0); // süresi dolmuş iş çalıştırılmaz
  assert.equal(store[pkey(A)], undefined); // temizlendi
  assert.equal(store[rkey(A)], undefined); // bayat sonuç da süpürüldü
  assert.deepEqual(store[pkey(B)], jobB); // taze B işi korundu
  assert.equal(store.sent.length, 0);
});

test("kendi anahtarındaki kayıt başka profili gösteriyorsa (zehirli kayıt) tüketilmez de silinmez", async () => {
  const store = baseStore();
  store[pkey(A)] = { url: B, t: Date.now(), auto: true, run: "tokX" };
  const scA = profileScene("Ali Yılmaz");
  await loadTab(store, A, scA)();
  assert.equal(scA.connectBtn.clicked, 0);
  assert.equal(store[pkey(A)].url, B); // kayıt olduğu gibi durur
  assert.equal(store[rkey(A)], undefined);
  assert.equal(store.sent.length, 0);
});

test("iptal token'ı yalnız kendi işini durdurur: cancelledRun başka işin token'ını tutmazsa o iş sürer", async () => {
  const store = baseStore();
  store[pkey(B)] = { url: B, t: Date.now(), auto: true, run: "tokB" };
  store.cancelledRun = "tokA"; // başka (eski) işin iptali
  const scB = profileScene("Veli Kaya");
  await loadTab(store, B, scB)();
  assert.equal(scB.connectBtn.clicked, 1);
  assert.equal(store[rkey(B)].ok, true);
  assert.equal(store[rkey(B)].cancelled, undefined);
  assert.equal(store.cancelledRun, "tokA"); // iptal kaydı başka işler okurken ezilmedi/silinmedi
});

// --- Ana sekme (core+people+send): yazıcılar ve süpürme ---
const mainCombined = load2("core.js") + "\n" + load2("people.js") + "\n" + load2("send.js") +
  "\n;({ viaProfile, addEntry, sweepPending, setBoxGrid: (el) => { boxGrid = el; } })";
const card = ({ slug, name }) => {
  const a = new El("a", { href: `https://www.linkedin.com/in/${slug}/?trk=x`, text: name });
  const b = new El("button", { aria: `Invite ${name} to connect`, text: "Connect" });
  const el = new El("div", { innerText: `${name}\n3 mutual connections` }).append(a, new El("div").append(b));
  return { el, a, b };
};
const loadMain = (store, hooks) => {
  const body = new El("body");
  const document = {
    body,
    querySelectorAll: (sel) => body.querySelectorAll(sel),
    querySelector: () => null,
    getElementById: () => null,
    createElement: (tag) => new El(tag),
  };
  const flags = { alive: true };
  const opened = [];
  const s = { min: 1, cap: 15, today: 0, week: 0, dry: false, status: "idle", msg: "" };
  const api = vm.runInNewContext(mainCombined, {
    document, MutationObserver: class { observe() {} }, URL, console,
    chrome: sharedChrome(store, hooks),
    location: { pathname: "/mynetwork/", href: "https://www.linkedin.com/mynetwork/grow/" },
    alive: () => flags.alive, profileToken: null, s,
    set: (o) => Object.assign(s, o), refresh: async () => {},
    getComputedStyle, setTimeout: fastTimeout, clearTimeout,
    window: { open: (u) => opened.push(u) },
  });
  api.setBoxGrid(new El("div"));
  return { ...api, _flags: flags, _opened: opened, _s: s };
};
const evt = { preventDefault() {}, stopImmediatePropagation() {} };

test("sweepPending: yalnız süresi dolan pending/result kayıtları silinir; taze kayıtlar ve diğer veriler korunur", async () => {
  const now = Date.now();
  const jobB = { url: B, t: now, auto: true, run: "tokB" };
  const store = {
    sent: [now], people: { [A]: { n: 1 } }, min: 10,
    [pkey(A)]: { url: A, t: now - 120000 },
    [pkey(B)]: jobB,
    [rkey(A)]: { url: A, ok: true, t: now - 120000 },
    [rkey(B)]: { url: B, ok: true, t: now },
    pendingConnect: { url: A, t: now - 120000 }, // eski küresel anahtar: süpürme alanına girmez, dokunulmaz
  };
  const { sweepPending } = loadMain(store);
  await sweepPending();
  assert.equal(store[pkey(A)], undefined);
  assert.equal(store[rkey(A)], undefined);
  assert.deepEqual(store[pkey(B)], jobB);
  assert.equal(store[rkey(B)].ok, true);
  assert.deepEqual(store.sent, [now]);
  assert.deepEqual(store.people, { [A]: { n: 1 } });
  assert.equal(store.min, 10);
  assert.equal(store.pendingConnect.url, A); // eski anahtara yazma/silme yok: yalnız yeni anahtarlar süpürülür
});

test("manuel kopya tıklamaları: iki profilin kaydı da ayrı anahtara yazılır, biri diğerini ezmez", async () => {
  const store = { sent: [] };
  const api = loadMain(store);
  const cA = card({ slug: "ali-yilmaz", name: "Ali Yılmaz" });
  const cB = card({ slug: "veli-kaya", name: "Veli Kaya" });
  const eA = { clone: cA.el, src: null, url: A }, eB = { clone: cB.el, src: null, url: B };
  api.addEntry(eA, 3);
  api.addEntry(eB, 4);
  await cA.b._listeners.click(evt);
  await cB.b._listeners.click(evt);
  assert.deepEqual(api._opened, [A, B]); // iki profil sekmesi de açıldı
  assert.equal(store[pkey(A)].url, A);
  assert.equal(store[pkey(B)].url, B); // ikinci yazım birincisini ezmedi
  assert.equal(store.pendingConnect, undefined); // tek küresel anahtar kullanılmadı
});

test("viaProfile başka profilin bekleyen kaydını ezmez; başarılı iş yalnız kendi profilinin sonucunu okur", async () => {
  const store = { sent: [] };
  const jobB = { url: B, t: Date.now() }; // elle açılan başka iş bekliyor
  store[pkey(B)] = jobB;
  const opened = [];
  const api = loadMain(store, {
    onMsg: (m, st) => {
      if (m.type !== "openProfile") return;
      opened.push(m.url);
      delete st[pkey(A)]; // profil sekmesi kendi işini tüketti
      st[rkey(A)] = { url: A, ok: true, t: Date.now() };
    },
  });
  const cA = card({ slug: "ali-yilmaz", name: "Ali Yılmaz" });
  const m = { url: A, clone: cA.el };
  assert.equal(await api.viaProfile(m, 1), true);
  assert.deepEqual(opened, [A]);
  assert.deepEqual(store[pkey(B)], jobB); // B kaydı ne ezildi ne silindi
  assert.equal(store[pkey(A)], undefined);
  assert.equal(store.pendingConnect, undefined);
});

test("viaProfile kayıt yazılırken Durdur: yalnız kendi kaydı temizlenir, başka profilin bekleyen işi korunur", async () => {
  const store = { sent: [] };
  const jobB = { url: B, t: Date.now(), auto: true, run: "tokB" };
  store[pkey(B)] = jobB;
  let api;
  const msgs = [];
  api = loadMain(store, {
    onSet: (o) => { if (o[pkey(A)]) api._flags.alive = false; }, // Durdur tam A kaydı yazılırken
    onMsg: (m) => msgs.push(m.type),
  });
  const cA = card({ slug: "ali-yilmaz", name: "Ali Yılmaz" });
  const m = { url: A, clone: cA.el };
  assert.equal(await api.viaProfile(m, 1), false);
  assert.deepEqual(msgs.filter((x) => x === "openProfile"), []); // sekme hiç açılmadı
  assert.equal(m.uncertain, undefined); // iptal belirsiz değildir
  assert.equal(store[pkey(A)], undefined); // kendi temizliği yapıldı
  assert.deepEqual(store[pkey(B)], jobB); // ötekinin bekleyen işi bozulmadı
});
