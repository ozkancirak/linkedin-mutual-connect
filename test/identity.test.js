// Bağımlılıksız regresyon testleri: `node --test`
// src/core.js + src/people.js'i sahte DOM ile yükler. Kimlik yalnız TAM profil yolundan:
// aynı/örtüşen isimler, eksik/yanlış adres, belirsiz çoklu düğme ve geri dönüştürülen (SPA) DOM
// hiçbir zaman yanlış kişinin Bağlan düğmesini döndürmemeli.
const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");

const load2 = (name) => fs.readFileSync(path.join(__dirname, "..", "src", name), "utf8");
const combined = load2("core.js") + "\n" + load2("people.js") + "\n" + load2("send.js") + "\n;({ btnByUrl, liveBtnFor, profileUrl, personKey, viaProfile, addEntry, marks, byUrl, setBoxGrid: (el) => { boxGrid = el; } })";

// En küçük sahte öğe: insanlar.js/core.js/send.js'in kullandığı düğme/bağlantı/üst zinciri API'leri
const matchTok = (el, tok) =>
  tok === "button" ? el.tagName === "BUTTON"
  : tok === 'a[href*="/in/"]' ? el.tagName === "A" && (el.href || el.getAttribute?.("href") || "").includes("/in/")
  : tok === "a" ? el.tagName === "A"
  : tok === "[role=dialog]" || tok === "[role=alertdialog]" ? el.getAttribute("role") === tok.slice(6, -1)
  : tok === "dialog[open]" ? el.tagName === "DIALOG"
  : tok === "[role=button]" ? el.getAttribute("role") === "button"
  : tok === "[role=menuitem]" ? el.getAttribute("role") === "menuitem"
  : tok.startsWith(".") ? (el.getAttribute("class") || "").split(/\s+/).includes(tok.slice(1))
  : el.tagName === tok.toUpperCase();
const match = (el, sel) => sel.split(",").some((t) => matchTok(el, t.trim()));
class El {
  constructor(tag, { href = "", text = "", aria = "", innerText, role = "", className = "" } = {}) {
    this.tagName = tag.toUpperCase();
    this.href = href;
    this.textContent = text;
    this.innerText = innerText ?? text;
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
  }
  append(...kids) { for (const k of kids) { k.parentElement = this; this.children.push(k); } return this; }
  getAttribute(n) { return this._attrs[n] ?? null; }
  contains(el) { for (let e = el; e; e = e.parentElement) if (e === this) return true; return false; }
  click() { this.clicked++; this._onClick?.(); }
  addEventListener(type, fn) { this._listeners[type] = fn; }
  getClientRects() { return [{}]; }
  querySelectorAll(sel) {
    const out = [];
    const walk = (e) => { for (const c of e.children) { if (match(c, sel)) out.push(c); walk(c); } };
    walk(this);
    return out;
  }
  querySelector(sel) { return this.querySelectorAll(sel)[0] || null; }
}

// Bir öneri kartı: profil bağlantısı + eylem alanında düğme(ler); kart yazısı ortak bağlantı içerir
const card = ({ slug, name, btnText = "Connect", aria = "", extraBtns = [] }) => {
  const a = new El("a", { href: `https://www.linkedin.com/in/${slug}/?trk=public_profile_badge-viewprofile`, text: name });
  const b = new El("button", { aria, text: btnText });
  const el = new El("div", { innerText: `${name}\n3 mutual connections` })
    .append(a, new El("div").append(b, ...extraBtns));
  return { el, a, b };
};

const load = (...cards) => {
  const body = new El("body").append(...cards.map((c) => c.el));
  const document = { body, querySelectorAll: (sel) => body.querySelectorAll(sel), querySelector: () => null, getElementById: () => null, createElement: (tag) => new El(tag) };
  const MutationObserver = class { observe() {} };
  const store = {}, opened = [], windowOpened = [];
  const chrome = {
    storage: { local: {
      get: async (k) => (Array.isArray(k) ? Object.fromEntries(k.map((x) => [x, store[x]])) : { [k]: store[k] }),
      set: async (o) => Object.assign(store, o),
      remove: async (k) => { delete store[k]; },
    } },
    runtime: { sendMessage: async (msg) => {
      if (msg.type === "openProfile") { opened.push(msg.url); store["connectResult:" + new URL(msg.url).pathname] = { url: msg.url, ok: true, t: Date.now() }; return { tabId: 7 }; }
      return true;
    } },
  };
  const api = vm.runInNewContext(combined, {
    document, MutationObserver, URL, console, chrome,
    location: { pathname: "/mynetwork/grow/" }, // wire() tıklama anındaki yolu sabitler; tarayıcıda her zaman var
    alive: () => true, refresh: async () => {}, getComputedStyle: () => ({ display: "block", visibility: "visible" }),
    setTimeout, clearTimeout, window: { open: (u) => windowOpened.push(u) },
  });
  api._store = store; api._opened = opened; api._windowOpened = windowOpened;
  return api;
};

// Ortak bağlantısı ÖNCE gelen kart: ortak bağlantının bağlantısı + sahibinin fotoğraf/ad bağlantıları (aynı adres tekrarı) + tek Bağlan
const mutualCard = ({ ownerSlug = "ali-yilmaz", ownerName = "Ali Yılmaz", aria = "", btnText = "Connect", mutualSlug = "eda-kaya", mutualName = "Eda Kaya", withMutual = true } = {}) => {
  const link = (slug, text) => new El("a", { href: `https://www.linkedin.com/in/${slug}/?trk=x`, text });
  const b = new El("button", { aria, text: btnText });
  const parts = withMutual ? [link(mutualSlug, mutualName)] : [];
  parts.push(link(ownerSlug, ""), link(ownerSlug, ownerName), new El("div").append(b));
  const el = new El("div", { innerText: `${ownerName}\n3 mutual connections\n${mutualName} is a mutual connection` }).append(...parts);
  return { el, b };
};
const MUTUAL = "https://www.linkedin.com/in/eda-kaya";

const HEDEF = "https://www.linkedin.com/in/ali-yilmaz"; // hedef kişi

test("aynı isimli iki kişiden TAM adres yalnızca doğru kişinin düğmesini verir (sıra/dizge değil)", () => {
  const baska = card({ slug: "ali-yilmaz-baska-9", name: "Ali Yılmaz" }); // önce DOM'da, aynı ad
  const hedef = card({ slug: "ali-yilmaz", name: "Ali Yılmaz" });
  const api = load(baska, hedef);
  // sorgu + parça + son eğik çizgi hedefle aynı kişi sayılır
  assert.equal(api.btnByUrl(HEDEF + "/?trk=x#top"), hedef.b);
  assert.equal(api.btnByUrl("https://www.linkedin.com/in/ali-yilmaz-baska-9"), baska.b);
});

test("örtüşen/alt-dizge isim ya da eksik/yapan adres düğme vermez", () => {
  const tek = card({ slug: "ali-yilmaz", name: "Ali Yılmaz" });
  const api = load(tek);
  assert.equal(api.btnByUrl("https://www.linkedin.com/in/ali"), null); // önek/alt dizge yetmez
  assert.equal(api.btnByUrl(""), null);
  assert.equal(api.btnByUrl(undefined), null);
  assert.equal(api.btnByUrl("t:Ali Yılmaz|Mühendis"), null); // eski metin anahtarı kimlik değil
  assert.equal(api.btnByUrl("https://www.linkedin.com/company/ali-yilmaz"), null); // profil olmayan adres
  assert.equal(api.btnByUrl("https://www.linkedin.com/in/ali-yilmaz/recent-activity/"), null); // profil dışı yol
});

test("belirsizse düğme yok: aynı adres iki kartta ya da bir kartta iki Bağlan", () => {
  const bir = card({ slug: "ali-yilmaz", name: "Ali Yılmaz" });
  const iki = card({ slug: "ali-yilmaz", name: "Ali Yılmaz" });
  assert.equal(load(bir, iki).btnByUrl(HEDEF), null);

  const ikinciBtn = new El("button", { aria: "Invite Ali Yılmaz to connect", text: "Connect" });
  const cift = card({ slug: "ali-yilmaz", name: "Ali Yılmaz", extraBtns: [ikinciBtn] });
  assert.equal(load(cift).btnByUrl(HEDEF), null);
});

test("yanlış düğme seçilmez: hedef kartta Bağlan yoksa başka kartın Bağlanı dönmez", () => {
  const hedefsiz = card({ slug: "ali-yilmaz", name: "Ali Yılmaz", btnText: "Mesaj" });
  const baskasi = card({ slug: "veli-kaya", name: "Veli Kaya" });
  assert.equal(load(hedefsiz, baskasi).btnByUrl(HEDEF), null);
});

test("liveBtnFor: saklı düğme ancak kartı hâlâ TAM hedefi gösteriyorsa kullanılır", () => {
  const hedef = card({ slug: "ali-yilmaz", name: "Ali Yılmaz" });
  const api = load(hedef);
  assert.equal(api.liveBtnFor({ url: HEDEF, src: hedef.b }), hedef.b);
  // adres yoksa saklı düğme bile tıklanmaz
  assert.equal(api.liveBtnFor({ url: null, src: hedef.b }), null);
  assert.equal(api.liveBtnFor({ url: "t:Ali Yılmaz|X", src: hedef.b }), null);
});

test("SPA/geri dönüşüm: kart başka kişiyi gösterince saklı düğme geçersiz, adres güncel değilse hiçbiri yok", () => {
  const hedef = card({ slug: "ali-yilmaz", name: "Ali Yılmaz" });
  const api = load(hedef);
  hedef.a.href = "https://www.linkedin.com/in/veli-kaya"; // DOM geri dönüştürüldü: aynı düğüm artık başka kişi
  assert.equal(api.liveBtnFor({ url: HEDEF, src: hedef.b }), null);
  assert.equal(api.btnByUrl(HEDEF), null);
  // yeni kimlikle (ve yalnızca onunla) aynı düğüm doğru kişiye aittir
  assert.equal(api.liveBtnFor({ url: "https://www.linkedin.com/in/veli-kaya", src: hedef.b }), hedef.b);
});

test("kopmuş saklı düğme yerine TAM adresle taze düğme bulunur", () => {
  const hedef = card({ slug: "ali-yilmaz", name: "Ali Yılmaz" });
  const api = load(hedef);
  const kopuk = new El("button", { text: "Connect" });
  kopuk.isConnected = false;
  assert.equal(api.liveBtnFor({ url: HEDEF, src: kopuk }), hedef.b);
});

test("personKey/profileUrl: adres kanonikleşir, bağlantısız kart anahtar üretmez", () => {
  const adresli = card({ slug: "Ali-Yilmaz", name: "Ali Yılmaz" });
  const adresliApi = load(adresli);
  assert.equal(adresliApi.profileUrl(adresli.el), HEDEF);
  assert.equal(adresliApi.personKey(adresli.el), HEDEF);

  const baglantisiz = new El("div", { innerText: "Ali Yılmaz\nMühendis" }).append(new El("button", { text: "Connect" }));
  const { personKey } = load({ el: baglantisiz });
  assert.equal(personKey(baglantisiz), null); // ad+başlık metni anahtar OLMAZ
});

test("ortak bağlantı önce gelse bile düğme etiketi sahibi ayırt eder: ilk bağlantı varsayılmaz", () => {
  const c = mutualCard({ aria: "Invite Ali Yılmaz to connect" });
  const api = load(c);
  assert.equal(api.profileUrl(c.el, c.b), HEDEF); // ortak bağlantının adresi değil, kart sahibinin adresi
  assert.equal(api.personKey(c.el, c.b), HEDEF);
  assert.equal(api.profileUrl(c.el), null); // düğmesiz: iki farklı adres belirsizdir, ilk bağlantı sahip sayılmaz
  assert.equal(api.btnByUrl(HEDEF), c.b);
  assert.equal(api.btnByUrl(MUTUAL), null); // ortak bağlantının adresiyle sahibinin düğmesi asla eşleşmez
  assert.equal(api.liveBtnFor({ url: HEDEF, src: c.b }), c.b);
  assert.equal(api.liveBtnFor({ url: MUTUAL, src: c.b }), null); // saklı düğme ortak adına kullanılmaz
});

test("ortak bağlantı önce ve düğme etiketi ayırt etmiyorsa kart belirsizdir: hiçbir düğme seçilmez", () => {
  const c = mutualCard({ aria: "", btnText: "Bağlantı kur" });
  const api = load(c);
  assert.equal(api.profileUrl(c.el, c.b), null);
  assert.equal(api.personKey(c.el, c.b), null);
  assert.equal(api.btnByUrl(HEDEF), null);
  assert.equal(api.btnByUrl(MUTUAL), null);
  assert.equal(api.liveBtnFor({ url: HEDEF, src: c.b }), null);
  assert.equal(api.liveBtnFor({ url: MUTUAL, src: c.b }), null);
});

test("tekrarlanan aynı sahip adresi (fotoğraf+ad) genel etiketle bile korunur", () => {
  const c = mutualCard({ aria: "", btnText: "Bağlantı kur", withMutual: false });
  const api = load(c);
  assert.equal(api.profileUrl(c.el, c.b), HEDEF);
  assert.equal(api.btnByUrl(HEDEF), c.b);
});

test("yalnız ilk ad eşleşmesi tek kişide yeter, aynı ilk adlı iki kişide belirsizdir", () => {
  const tek = mutualCard({ aria: "Invite Ali to connect" });
  assert.equal(load(tek).profileUrl(tek.el, tek.b), HEDEF);
  const ayniAd = mutualCard({ aria: "Invite Ali to connect", mutualSlug: "ali-kaya", mutualName: "Ali Kaya" });
  assert.equal(load(ayniAd).profileUrl(ayniAd.el, ayniAd.b), null);
});

test("viaProfile (gerçek yedek akış): yalnız sahip profilini açar; ortak/belirsiz kayıt hiç açılmaz", async () => {
  const c = mutualCard({ aria: "Invite Ali Yılmaz to connect" });
  const api = load(c);
  const url = api.personKey(c.el, c.b);
  assert.equal(url, HEDEF);
  assert.equal(await api.viaProfile({ url, src: c.b, clone: c.el }, 1), true);
  assert.deepEqual(api._opened, [HEDEF]);
  assert.equal(api._store["pendingConnect:/in/ali-yilmaz"].url, HEDEF);
  assert.notEqual(api._store["pendingConnect:/in/ali-yilmaz"].url, MUTUAL);

  // Zehirli kayıt: adres ortak bağlantıyı gösteriyor ama kopyanın sahibi başka kişi
  assert.equal(await api.viaProfile({ url: MUTUAL, src: c.b, clone: c.el }, 1), false);
  assert.deepEqual(api._opened, [HEDEF]); // yeni sekme açılmadı

  // Belirsiz kopya: doğru adres elle verilse bile sekme açılmaz
  const amb = mutualCard({ aria: "", btnText: "Bağlantı kur" });
  const api2 = load(amb);
  assert.equal(await api2.viaProfile({ url: HEDEF, src: amb.b, clone: amb.el }, 1), false);
  assert.deepEqual(api2._opened, []);
  assert.equal(api2._store["pendingConnect:/in/ali-yilmaz"], undefined);
});

test("kopya tıklaması gerçek sahibinin düğmesini seçer; belirsiz/zehirli kopya kaydı hiç oluşmaz", async () => {
  const docCard = mutualCard({ aria: "Invite Ali Yılmaz to connect" });
  const cloneCard = mutualCard({ aria: "Invite Ali Yılmaz to connect" }); // kopya: ayrı elemanlar
  const api = load(docCard);
  api.setBoxGrid(new El("div"));
  const entry = { clone: cloneCard.el, src: docCard.b, url: api.personKey(docCard.el, docCard.b) };
  api.addEntry(entry, 3);
  assert.equal(api.marks.length, 1);
  assert.equal(entry.url, HEDEF);
  assert.equal(api.byUrl.get(HEDEF), entry);
  docCard.b._onClick = () => { docCard.b.innerText = "Pending"; docCard.b.textContent = "Pending"; };
  const handler = cloneCard.b._listeners.click;
  assert.equal(typeof handler, "function");
  await handler({ preventDefault() {}, stopImmediatePropagation() {} });
  assert.equal(docCard.b.clicked, 1); // gerçek kartın düğmesi
  assert.equal(cloneCard.b.clicked, 0); // kopyanın kendisi değil

  // Belirsiz kopya: kayıt oluşmaz, adres anahtarlanmaz
  const ambClone = mutualCard({ aria: "", btnText: "Bağlantı kur" });
  const api2 = load(mutualCard({ aria: "Invite Ali Yılmaz to connect" }));
  api2.setBoxGrid(new El("div"));
  api2.addEntry({ clone: ambClone.el, src: ambClone.b, url: HEDEF }, 3);
  assert.equal(api2.marks.length, 0);
  assert.equal(api2.byUrl.has(HEDEF), false);

  // Zehirli kopya: adres ortak bağlantı, kopya sahibi başka kişi
  const zehirli = mutualCard({ aria: "Invite Ali Yılmaz to connect" });
  api.addEntry({ clone: zehirli.el, src: zehirli.b, url: MUTUAL }, 3);
  assert.equal(api.marks.length, 1);
  assert.equal(api.byUrl.has(MUTUAL), false);
});

test("kopya tıklamasında gerçek kart sayfada yoksa doğru sahip adresi açılır, ortak değil", async () => {
  const api = load();
  api.setBoxGrid(new El("div"));
  const cloneCard = mutualCard({ aria: "Invite Ali Yılmaz to connect" });
  const entry = { clone: cloneCard.el, src: null, url: HEDEF };
  api.addEntry(entry, 3);
  assert.equal(api.marks.length, 1);
  await cloneCard.b._listeners.click({ preventDefault() {}, stopImmediatePropagation() {} });
  assert.deepEqual(api._windowOpened, [HEDEF]);
  assert.equal(api._store["pendingConnect:/in/ali-yilmaz"].url, HEDEF);
});
