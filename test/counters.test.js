// Sekmeler arası sayaç tutarlılığı regresyonları: `node --test`
// Gerçek background.js (tek yazar kuyruğu) + gerçek src/core.js, iki ayrı "sekme" bağlamında ve
// gecikmeli paylaşımlı sahte storage üzerinde yüklenir: kuyruk olmasa read-modify-write yarışı
// eşzamanlı yazımlardan birini ezerdi. Panel tarafında storage.onChanged -> today/week tazeleme denenir.
const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");

const read = (p) => fs.readFileSync(path.join(__dirname, "..", p), "utf8");
const coreSrc = read("src/core.js");
const DAY = 864e5;
const tick = () => new Promise((r) => setTimeout(r, 5)); // sabit gecikme: eşzamanlı okumaların hepsi yazımlardan önce biter (kuyruk yoksa ezme deterministik)
const flush = () => new Promise((r) => setTimeout(r, 25));

// Paylaşımlı storage: her okuma/yazma gecikmeli (iki sekme aynı anda okuyup birbirini ezebilsin diye);
// okuma diziyi kopyalar (gerçek chrome.storage da serileştirilmiş kopya döner)
const delayedStorage = (store) => ({
  get: async (k) => {
    await tick();
    const val = (x) => (Array.isArray(store[x]) ? [...store[x]] : store[x]);
    return Array.isArray(k) ? Object.fromEntries(k.map((x) => [x, val(x)])) : { [k]: val(k) };
  },
  set: async (o) => { await tick(); Object.assign(store, o); },
  remove: async (k) => { await tick(); delete store[k]; },
});

// Gerçek background.js'i yükle; mesajları dinleyiciye taşıyan sendMessage döndür
const loadBackground = (store) => {
  let listener = null;
  const chrome = {
    runtime: { onMessage: { addListener: (fn) => { listener = fn; } } },
    tabs: { create: async () => ({ id: 99 }), remove: async () => {} },
    storage: { local: delayedStorage(store) },
  };
  vm.runInNewContext(read("background.js"), { chrome, console });
  assert.equal(typeof listener, "function");
  return (msg, tabId = 1) => new Promise((resolve) => listener(msg, { tab: { id: tabId } }, resolve));
};

// Bir "sekme": gerçek core.js, kendi chrome'u; recordSent arka plana gider (sendToBg yoksa runtime da yok)
const loadTab = (store, sendToBg) => {
  const chrome = {
    storage: { local: delayedStorage(store) },
    runtime: sendToBg ? { sendMessage: (msg) => sendToBg(msg) } : undefined,
  };
  return vm.runInNewContext(coreSrc + "\n;({ recordSent, counts })", { chrome, URL, console });
};

test("iki sekme eşzamanlı recordSent: hiçbiri ezilmez, kayan 7 gün penceresi korunur", async () => {
  const now0 = Date.now();
  const store = { sent: [now0 - 8 * DAY, now0 - 6 * DAY, now0 - 1000] }; // 8 günlük düşmeli, 6 günlük kalmalı
  const sendToBg = loadBackground(store);
  const tabA = loadTab(store, sendToBg), tabB = loadTab(store, sendToBg);
  await Promise.all([tabA.recordSent(), tabB.recordSent(), tabA.recordSent(), tabB.recordSent(), tabB.recordSent()]);
  assert.equal(store.sent.length, 7); // 6 günlük + 1 sn + 5 yeni; kuyruk yoksa yarış bir kısmını ezerdi
  assert.ok(!store.sent.includes(now0 - 8 * DAY));
  assert.ok(store.sent.includes(now0 - 6 * DAY));
  assert.ok(store.sent.every((t) => Date.now() - t < 7 * DAY));
  assert.equal(store.sent.filter((t) => t >= now0).length, 5);
  const c = await tabA.counts();
  const mid = new Date().setHours(0, 0, 0, 0);
  assert.equal(c.wk.length, 7);
  assert.equal(c.today, store.sent.filter((t) => t >= mid).length);
});

test("arka plan kuyruğu: beklemeden arka arkaya gelen recordSent mesajları sırayla yazılır, hepsi ok döner", async () => {
  const store = { sent: [] };
  const sendToBg = loadBackground(store);
  const replies = await Promise.all(Array.from({ length: 6 }, (_, i) => sendToBg({ type: "recordSent" }, i + 1)));
  assert.ok(replies.every((r) => r?.ok === true));
  assert.equal(store.sent.length, 6);
});

test("yedek: arka plana ulaşılamazsa, yanıt ok değilse ya da runtime yoksa recordSent yine de sayacı artırır", async () => {
  const store = { sent: [] };
  const t0 = Date.now();
  await loadTab(store, async () => { throw new Error("could not connect"); }).recordSent(); // arka plan yok
  await loadTab(store, async () => true).recordSent(); // eski/sahte dinleyici: ok yanıtı yok (mevcut test düzenleri böyle)
  await loadTab(store, null).recordSent(); // runtime yok (birim test ortamı)
  assert.equal(store.sent.length, 3);
  assert.ok(store.sent.every((t) => t >= t0 && Date.now() - t < 7 * DAY));
});

// Panel: en küçük sahte DOM (panel.test.js deseni) + yakalanan onChanged dinleyicisi
const loadPanel = (store) => {
  const els = {};
  let changedListener = null;
  const el = () => ({
    style: {}, textContent: "", innerHTML: "", value: "", className: "", disabled: false, offsetHeight: 400,
    classList: { toggle() {} },
    getBoundingClientRect: () => ({ height: 44, top: 100, bottom: 144 }),
  });
  const root = {
    innerHTML: "", activeElement: null,
    querySelector: () => el(),
    getElementById: (id) => els[id] || (els[id] = el()),
    querySelectorAll: () => [],
  };
  const host = { style: {}, attachShadow: () => root };
  const document = { createElement: () => host, body: { append() {} } };
  const chrome = {
    runtime: { getManifest: () => ({ version: "test" }) },
    storage: {
      local: delayedStorage(store),
      onChanged: { addListener: (fn) => { changedListener = fn; } },
    },
  };
  const api = vm.runInNewContext(coreSrc + "\n" + read("src/panel.js") + "\n;({ s })", {
    chrome, document, location: { pathname: "/mynetwork/" }, console, URL, marks: [], innerHeight: 900,
  });
  assert.equal(typeof changedListener, "function");
  return { s: api.s, fire: (ch, area) => changedListener(ch, area) };
};

test('panel: başka sekmede "sent" değişince today/week tazelenir; ilgisiz değişim tazelemez', async () => {
  const mid = new Date().setHours(0, 0, 0, 0);
  const store = { sent: [mid + 1000, mid - DAY + 1000, Date.now() - 8 * DAY] }; // bugün, dün (bu hafta), süresi dolmuş
  const { s, fire } = loadPanel(store);
  fire({ sent: { newValue: store.sent } }, "local");
  await flush();
  assert.equal(s.today, 1);
  assert.equal(s.week, 2); // 8 günlük pencere dışında

  store.sent = [...store.sent, Date.now()]; // başka sekme gönderdi; dinleyici ateşlenmeden sayaç bayat kalır
  await flush();
  assert.equal(s.today, 1);

  fire({ sent: { newValue: store.sent } }, "local");
  await flush();
  assert.equal(s.today, 2);
  assert.equal(s.week, 3);

  store.sent = [...store.sent, Date.now()];
  fire({ people: { newValue: {} } }, "local"); // sent yok: tazeleme yok
  await flush();
  assert.equal(s.today, 2);
  fire({ sent: { newValue: store.sent } }, "sync"); // local dışı alan: tazeleme yok
  await flush();
  assert.equal(s.today, 2);
  fire({ sent: { newValue: store.sent } }, "local");
  await flush();
  assert.equal(s.today, 3);
  assert.equal(s.week, 4);
});
