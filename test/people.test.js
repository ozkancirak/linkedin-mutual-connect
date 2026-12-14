// Bağımlılıksız regresyon testleri: `node --test`
// Öneri kartlarındaki Bağlan aksiyonları: <button> dışında [role="button"] ve custom-invite bağlantısı,
// görünür-only filtreleme ve 2'li satır itemOf davranışı. Kimlik katmanı sıkıdır: adres yalnız TAM
// profil yolundan çözülür; önek ya da eski `t:` metin anahtarı asla düğme vermez.
const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");

const load2 = (name) => fs.readFileSync(path.join(__dirname, "..", "src", name), "utf8");
const combined = load2("core.js") + "\n" + load2("people.js") + "\n" + load2("send.js") +
  "\n;({ itemOf, hasConnect, pageConnects, firstConnect, scanOnce, btnByUrl, liveBtnFor, cardOf, personKey, marks, byUrl })";

const matchTok = (el, tok) =>
  tok === "button" ? el.tagName === "BUTTON"
  : tok === '[role="button"]' ? el.getAttribute("role") === "button"
  : tok === 'a[href*="/custom-invite"]' ? el.tagName === "A" && (el.getAttribute("href") || "").includes("/custom-invite")
  : tok === 'a[href*="/in/"]' ? el.tagName === "A" && (el.href || el.getAttribute?.("href") || "").includes("/in/")
  : tok === "a" ? el.tagName === "A"
  : tok.startsWith("[role=") ? el.getAttribute("role") === tok.slice(6, -1).replace(/^"|"$/g, "")
  : tok.startsWith(".") ? (el.getAttribute("class") || "").split(/\s+/).includes(tok.slice(1))
  : el.tagName === tok.toUpperCase();
const match = (el, sel) => sel.split(",").some((t) => matchTok(el, t.trim()));

class El {
  constructor(tag, { href = "", text = "", aria = "", role = "", innerText, visible = true } = {}) {
    this.tagName = tag.toUpperCase();
    this.href = href;
    this.textContent = text;
    this.innerText = innerText ?? text;
    this._attrs = { "aria-label": aria, href };
    if (role) this._attrs.role = role;
    this.children = [];
    this.parentElement = null;
    this.isConnected = true;
    this.style = { cssText: "" };
    this.shadowRoot = null;
    this.clicked = 0;
    this._listeners = {};
    this._visible = visible;
  }
  append(...kids) { for (const k of kids) { k.parentElement = this; this.children.push(k); } return this; }
  insertBefore(node, ref) {
    const i = ref ? this.children.indexOf(ref) : -1;
    node.parentElement = this;
    if (i >= 0) this.children.splice(i, 0, node); else this.children.push(node);
    return node;
  }
  get firstChild() { return this.children[0] || null; }
  get firstElementChild() { return this.children[0] || null; }
  get outerHTML() { return `<${this.tagName.toLowerCase()}>${this.textContent}</${this.tagName.toLowerCase()}>`; }
  cloneNode(deep = true) {
    const c = new El(this.tagName, {
      href: this.href, text: this.textContent, aria: this._attrs["aria-label"] || "",
      role: this._attrs.role || "", innerText: this.innerText, visible: this._visible !== false,
    });
    c._attrs = { ...this._attrs };
    c.style.cssText = this.style.cssText || "";
    if (deep) for (const ch of this.children) c.append(ch.cloneNode(true));
    return c;
  }
  getAttribute(n) { return this._attrs[n] ?? null; }
  contains(el) { for (let e = el; e; e = e.parentElement) if (e === this) return true; return false; }
  click() { this.clicked++; }
  addEventListener(type, fn) { this._listeners[type] = fn; }
  getClientRects() { return this._visible === false ? [] : [{}]; }
  getBoundingClientRect() { return { top: 0, bottom: 10 }; }
  scrollIntoView() {}
  querySelectorAll(sel) {
    const out = [];
    const walk = (e) => { for (const c of e.children) { if (match(c, sel)) out.push(c); walk(c); } };
    walk(this);
    return out;
  }
  querySelector(sel) { return this.querySelectorAll(sel)[0] || null; }
}

const makeAction = (kind, { name = "Ali Yılmaz", slug = "ali-yilmaz", text, aria = "", visible = true } = {}) => {
  if (kind === "role") return new El("div", { role: "button", aria, text: text ?? `Connect with ${name}`, visible });
  if (kind === "link") return new El("a", { href: `https://www.linkedin.com/custom-invite/connect/?invitee=${slug}`, aria, text: text ?? `Connect with ${name}`, visible });
  return new El("button", { aria, text: text ?? "Connect", visible });
};
const makeCard = ({ slug, name, kind = "button", aria = "", text, visible = true, extraActions = [] } = {}) => {
  const action = makeAction(kind, { name, slug, text, aria, visible });
  const profile = new El("a", { href: `https://www.linkedin.com/in/${slug}/?trk=public_profile_badge`, text: name });
  const inner = new El("div", { innerText: `${name}\n3 mutual connections` }).append(action, ...extraActions);
  const el = new El("li", { innerText: `${name}\n3 mutual connections` }).append(profile, inner);
  return { el, inner, action, profile };
};
const rowOf = (...cards) => new El("ul").append(...cards.map((c) => c.el));
const pageOf = (...tops) => new El("div").append(...tops);

const HEDEF = "https://www.linkedin.com/in/ali-yilmaz";
const VELI = "https://www.linkedin.com/in/veli-kaya";

const load = (...tops) => {
  const body = new El("body").append(...tops);
  const document = {
    body,
    documentElement: { scrollHeight: 100 },
    querySelectorAll: (sel) => body.querySelectorAll(sel),
    querySelector: (sel) => body.querySelector(sel),
    getElementById: () => null,
    createElement: (tag) => new El(tag),
  };
  const store = {};
  const s = { min: 1, cap: 15, today: 0, week: 0, dry: true, status: "idle", msg: "", seen: 0, found: 0, open: false };
  const chrome = {
    storage: { local: {
      get: async (k) => (Array.isArray(k) ? Object.fromEntries(k.map((x) => [x, store[x]])) : { [k]: store[k] }),
      set: async (o) => Object.assign(store, o),
      remove: async (k) => { for (const x of [].concat(k)) delete store[x]; },
    } },
    runtime: { sendMessage: async () => ({ ok: true }) },
  };
  return vm.runInNewContext(combined, {
    document, MutationObserver: class { observe() {} }, URL, console, chrome,
    location: { pathname: "/mynetwork/grow/" }, s,
    set: (o) => Object.assign(s, o), alive: () => true, refresh: async () => {},
    getComputedStyle: (el) => ({ display: el?._visible === false ? "none" : "block", visibility: "visible" }),
    setTimeout, clearTimeout, window: { open() {} }, runId: 0, profileToken: null,
  });
};

test('[role="button"] kartı: TAM adres doğru eylemi verir; önek ve t: anahtarı vermez', () => {
  const ali = makeCard({ slug: "ali-yilmaz", name: "Ali Yılmaz", kind: "role" });
  const veli = makeCard({ slug: "veli-kaya", name: "Veli Kaya", kind: "role" });
  const api = load(pageOf(rowOf(ali, veli)));

  assert.equal(api.btnByUrl(HEDEF), ali.action);
  assert.equal(api.liveBtnFor({ url: HEDEF, src: ali.action }), ali.action);
  assert.equal(api.firstConnect(), ali.action);
  assert.equal(api.btnByUrl("https://www.linkedin.com/in/ali"), null); // önek/alt dizge kimlik değil
  assert.equal(api.btnByUrl("t:Ali Yılmaz|Mühendis"), null); // eski metin anahtarı kimlik değil
});

test('custom-invite bağlantısı kartı: "Connect with X" etiketiyle tanınır, sıradan bağlantı sayılmaz', () => {
  const ali = makeCard({ slug: "ali-yilmaz", name: "Ali Yılmaz", kind: "link" });
  const veli = makeCard({ slug: "veli-kaya", name: "Veli Kaya" });
  const api = load(pageOf(rowOf(ali, veli)));

  assert.equal(api.btnByUrl(HEDEF), ali.action);
  assert.equal(api.liveBtnFor({ url: HEDEF, src: ali.action }), ali.action);
  assert.equal(api.personKey(api.itemOf(ali.inner), ali.action), HEDEF);
  assert.equal(api.btnByUrl(VELI), veli.action);

  // custom-invite href tek başına yetmez: etiketi Bağlan değilse eylem sayılmaz
  const mesaj = makeCard({ slug: "ali-yilmaz", name: "Ali Yılmaz", kind: "link", text: "Mesaj" });
  const api2 = load(pageOf(rowOf(mesaj, veli)));
  const found = api2.pageConnects();
  assert.equal(found.length, 1);
  assert.equal(found[0], veli.action);
  assert.equal(api2.btnByUrl(HEDEF), null);
});

test("çok satırlı etiket ve getClientRects'siz ortam: Bağlan yine bulunur", () => {
  const ali = makeCard({ slug: "ali-yilmaz", name: "Ali Yılmaz", aria: "Connect\n  with Ali Yılmaz", text: "" });
  ali.action.getClientRects = undefined; // sahte/test ortamında dikdörtgen API'si yok: görünür sayılır
  const veli = makeCard({ slug: "veli-kaya", name: "Veli Kaya" });
  const api = load(pageOf(rowOf(ali, veli)));

  assert.equal(api.hasConnect(ali.inner), true);
  assert.equal(api.btnByUrl(HEDEF), ali.action);
  assert.equal(api.firstConnect(), ali.action);
});

test("gizli Bağlan elenir: tek gizli eylem hiç görünmez, görünürün yanındaki gizli kopya belirsizlik yaratmaz", () => {
  const gizli = makeCard({ slug: "ali-yilmaz", name: "Ali Yılmaz", visible: false });
  const veli = makeCard({ slug: "veli-kaya", name: "Veli Kaya" });
  const api = load(pageOf(rowOf(gizli, veli)));

  const found = api.pageConnects();
  assert.equal(found.length, 1);
  assert.equal(found[0], veli.action);
  assert.equal(api.firstConnect(), veli.action);
  assert.equal(api.hasConnect(gizli.inner), false);
  assert.equal(api.btnByUrl(HEDEF), null);
  assert.equal(api.btnByUrl(VELI), veli.action);

  const gizliKopya = makeAction("role", { visible: false });
  const ali = makeCard({ slug: "ali-yilmaz", name: "Ali Yılmaz", extraActions: [gizliKopya] });
  const api2 = load(pageOf(rowOf(ali, veli)));
  assert.equal(api2.cardOf(ali.action), ali.inner);
  assert.equal(api2.btnByUrl(HEDEF), ali.action); // gizli kopya ikinci aday sayılmadı
});

test("2'li satır: itemOf iç karttan profil bağlantılı satır öğesine çıkar (eski 3 kardeş eşiği kaçırıyordu)", () => {
  const ali = makeCard({ slug: "ali-yilmaz", name: "Ali Yılmaz" });
  const veli = makeCard({ slug: "veli-kaya", name: "Veli Kaya" });
  const api = load(pageOf(rowOf(ali, veli)));

  assert.equal(api.cardOf(ali.action), ali.inner); // ortak metni iç kutuda
  assert.equal(api.itemOf(ali.inner), ali.el);
  assert.equal(api.itemOf(veli.inner), veli.el);
  assert.equal(api.personKey(api.itemOf(ali.inner), ali.action), HEDEF);
  assert.equal(api.btnByUrl(HEDEF), ali.action);
});

test("scanOnce: 2'li satırdaki [role=button] ve custom-invite kartları üst alana eklenir", () => {
  const ali = makeCard({ slug: "ali-yilmaz", name: "Ali Yılmaz", kind: "role" });
  const veli = makeCard({ slug: "veli-kaya", name: "Veli Kaya", kind: "link" });
  const api = load(pageOf(rowOf(ali, veli)));

  assert.equal(api.scanOnce(), 2);
  assert.equal(api.marks.length, 2);
  assert.deepEqual([...api.marks].map((m) => m.url).sort(), [HEDEF, VELI].sort());
  assert.equal(api.byUrl.get(HEDEF).src, ali.action);
  assert.equal(api.byUrl.get(VELI).src, veli.action);
});
