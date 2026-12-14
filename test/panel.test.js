const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");

const source = ["core", "panel"].map((name) =>
  fs.readFileSync(path.join(__dirname, "..", "src", name + ".js"), "utf8")
).join("\n");

test("Panel davet planında günlük ve haftalık kalan hakkı gözetir", () => {
  const marks = Array.from({ length: 20 }, () => ({ sent: false }));
  const { s, info, WEEK_CAP } = vm.runInNewContext(source + "\n;({ s, info, WEEK_CAP })", {
    marks,
    location: { pathname: "/mynetwork/" },
    chrome: { runtime: { getManifest: () => ({ version: "test" }) } },
    document: {
      createElement: () => ({ style: {}, attachShadow: () => ({ querySelector: () => ({}) }) }),
      body: { append() {} },
    },
  });
  Object.assign(s, { dry: false, cap: 20, today: 0, week: WEEK_CAP - 1 });
  assert.match(info(), /<b>1<\/b> kişiye davet/);
  s.week = WEEK_CAP;
  assert.match(info(), /Haftalık limite ulaşıldı/);
  Object.assign(s, { week: 30, today: 18 });
  assert.match(info(), /<b>2<\/b> kişiye davet/);
  s.today = s.cap;
  assert.match(info(), /Günlük limite ulaşıldı/);
  marks.forEach((m) => { m.sent = true; });
  assert.match(info(), /Gönderilecek kişi kalmadı/);
});

// render()'ı uçtan uca çalıştıracak en küçük sahte DOM (counters.test.js deseni):
// prepend(string), gerçek DOM'daki gibi string'i metin düğümüne çevirir.
const loadPanel = () => {
  const els = {};
  const el = () => {
    const e = {
      style: {}, children: [], textContent: "", value: "", className: "", disabled: false, title: "", dataset: {}, attrs: {},
      offsetHeight: 400,
      setAttribute(k, v) { e.attrs[k] = String(v); },
      getAttribute(k) { return k in e.attrs ? e.attrs[k] : null; },
      classList: { toggle() {} },
      getBoundingClientRect: () => ({ height: 44, top: 100, bottom: 144 }),
      prepend(...nodes) {
        e.children.unshift(...nodes.map((n) => (typeof n === "string" ? { nodeType: 3, textContent: n } : n)));
      },
    };
    let html = "";
    Object.defineProperty(e, "innerHTML", {
      get: () => html,
      set: (v) => { html = v; e.children = []; }, // gerçek DOM: innerHTML ataması çocukları değiştirir
    });
    return e;
  };
  const modes = ["scan", "send"].map((mode) => { const b = el(); b.dataset.mode = mode; return b; });
  const root = {
    activeElement: null,
    querySelector: () => el(),
    getElementById: (id) => els[id] || (els[id] = el()),
    querySelectorAll: (sel) => (sel === "[data-mode]" ? modes : []),
  };
  const host = { style: {}, attachShadow: () => root };
  const document = {
    createElement: (t) => (t === "br" ? { tagName: "BR" } : host),
    body: { append() {} },
  };
  const { s, set } = vm.runInNewContext(source + "\n;({ s, set })", {
    marks: [],
    location: { pathname: "/mynetwork/" },
    chrome: { runtime: { getManifest: () => ({ version: "test" }) } },
    document, console, innerHeight: 900,
  });
  return { s, set, els, modes };
};

test("çalışırken mod düğmeleri disabled, durunca tekrar etkin", () => {
  const { set, modes } = loadPanel();
  assert.equal(modes.length, 2);
  set({ status: "idle" });
  assert.deepEqual(modes.map((b) => b.disabled), [false, false]);
  set({ status: "running" });
  assert.deepEqual(modes.map((b) => b.disabled), [true, true]);
  set({ status: "idle" });
  assert.deepEqual(modes.map((b) => b.disabled), [false, false]);
  assert.match(source, /\.seg button:disabled\{[^}]*cursor:not-allowed/);
  assert.match(source, /\.seg button:disabled\{[^}]*opacity:/);
});

test("uzun hata mesajında hap etiketi tam metni title olarak taşır", () => {
  const { set, els } = loadPanel();
  const long = "Üst üste 10 davet gitmedi: Davet e-posta doğrulaması istiyor. Biraz bekleyip tekrar dene.";
  set({ msg: long });
  assert.equal(els.tag.textContent, long);
  assert.equal(els.tag.title, long);
});

test("mesaj boşalınca title temizlenir ve ipucu eski mesajı tutmaz", () => {
  const { set, els } = loadPanel();
  set({ msg: "Günlük limite ulaşıldı" });
  assert.equal(els.tag.title, "Günlük limite ulaşıldı");
  set({ msg: "" });
  assert.equal(els.tag.title, "");
  assert.equal(els.tag.textContent, ""); // dry + bulunamayan kişi yok: yedek boş
  assert.deepEqual(els.hint.children, []);
});

test("HTML içeren mesaj innerHTML'e değil düz metin olarak işlenir", () => {
  const { set, els } = loadPanel();
  const evil = '<img src=x onerror="alert(1)"><b>Hata &amp; uyarı</b>';
  set({ msg: evil });
  assert.equal(els.tag.textContent, evil);
  assert.equal(els.tag.title, evil);
  assert.ok(!els.hint.innerHTML.includes(evil));
  assert.ok(!els.hint.innerHTML.includes("<img"));
  assert.equal(els.hint.children[0].nodeType, 3); // metin düğümü: ayrıştırılmış etiket değil
  assert.equal(els.hint.children[0].textContent, evil);
  assert.equal(els.hint.children[1].tagName, "BR");
});

test("kapalı kart inert + aria-hidden, hapta aria-expanded=false; açılınca tersi", () => {
  const { set, els } = loadPanel();
  set({ open: false });
  assert.equal(els.card.inert, true);
  assert.equal(els.card.getAttribute("aria-hidden"), "true");
  assert.equal(els.pill.getAttribute("aria-expanded"), "false");
  set({ open: true });
  assert.equal(els.card.inert, false);
  assert.equal(els.card.getAttribute("aria-hidden"), "false");
  assert.equal(els.pill.getAttribute("aria-expanded"), "true");
});

test("tüm etkileşimli düğmelerde görünür :focus-visible odağı var", () => {
  for (const sel of [".pill", ".seg button", ".step button", ".go"])
    assert.match(source, new RegExp(sel.replace(".", "\\.") + ":focus-visible"), sel);
  assert.match(source, /:focus-visible\{[^}]*outline:2px solid #0a66c2/);
  assert.match(source, /:focus-visible\{[^}]*outline-offset:/);
});
