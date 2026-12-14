// background.js profil sekmesi mesaj yetki denetimi: `node --test`
// openProfile: yalnız /mynetwork/ ana frame'inden /in/ profil adresi açılabilir; sahiplik izlenir.
// closeTab: yalnız sahibi (açan ana sekme) ya da sekmenin kendisi kapatabilir; rastgele tabId reddedilir.
const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");

const SRC = fs.readFileSync(path.join(__dirname, "..", "background.js"), "utf8");

const loadBg = ({ tabCreate } = {}) => {
  const created = [], removed = [];
  let msgHandler, removedHandler;
  const sent = [];
  const store = { sent: [] };
  const chrome = {
    storage: { local: {
      get: async (k) => (Array.isArray(k) ? Object.fromEntries(k.map((x) => [x, store[x]])) : { [k]: store[k] }),
      set: async (o) => Object.assign(store, o),
    } },
    runtime: {
      id: "ext-id",
      onMessage: { addListener: (fn) => { msgHandler = fn; } },
    },
    tabs: {
      create: async (o) => { created.push({ ...o }); return tabCreate ? tabCreate(o) : { id: 42 }; },
      remove: async (id) => { removed.push(id); },
      onRemoved: { addListener: (fn) => { removedHandler = fn; } },
    },
  };
  vm.runInNewContext(SRC, { chrome, console, URL, Date });
  const send = (msg, sender) => new Promise((resolve) => { const keep = msgHandler(msg, sender, (r) => { sent.push(r); resolve(r); }); if (keep !== true) resolve(undefined); });
  return { created, removed, send, fireRemoved: (id) => removedHandler?.(id), store };
};

const OWNER = { frameId: 0, id: "ext-id", tab: { id: 1, url: "https://www.linkedin.com/mynetwork/grow/" } };
const PROFILE = "https://www.linkedin.com/in/ali-yilmaz";

test("openProfile: /mynetwork/ ana frame'inden /in/ profili açılır, sahiplik kaydedilir", async () => {
  const bg = loadBg();
  assert.equal((await bg.send({ type: "openProfile", url: PROFILE }, OWNER))?.tabId, 42);
  assert.equal(bg.created.length, 1);
  assert.equal(bg.created[0].url, PROFILE);
  assert.equal(bg.created[0].active, true);
  assert.equal(bg.created[0].openerTabId, 1);
  // sahip sekme kapatabilir
  await bg.send({ type: "closeTab", tabId: 42 }, OWNER);
  assert.deepEqual(bg.removed, [42]);
});

test("openProfile: sender.url yedeğiyle /mynetwork/ kabul edilir, linkedin.com kökü de", async () => {
  const bg = loadBg();
  assert.equal((await bg.send({ type: "openProfile", url: "https://linkedin.com/in/ali-yilmaz/" }, { frameId: 0, id: "ext-id", url: "https://www.linkedin.com/mynetwork", tab: { id: 1 } }))?.tabId, 42);
});

test("openProfile: yabancı istekler reddedilir (sekme açılmaz)", async () => {
  for (const [label, msg, sender] of [
    ["yabancı eklenti", { type: "openProfile", url: PROFILE }, { frameId: 0, id: "other-ext", tab: { id: 1, url: "https://www.linkedin.com/mynetwork/" } }],
    ["alt frame", { type: "openProfile", url: PROFILE }, { ...OWNER, frameId: 2 }],
    ["mynetwork dışı sayfa", { type: "openProfile", url: PROFILE }, { frameId: 0, id: "ext-id", tab: { id: 1, url: "https://www.linkedin.com/feed/" } }],
    ["profil olmayan yol", { type: "openProfile", url: "https://www.linkedin.com/company/acme" }, OWNER],
    ["yabancı alan adı", { type: "openProfile", url: "https://evil-linkedin.com/in/ali" }, OWNER],
    ["alt yol", { type: "openProfile", url: "https://www.linkedin.com/in/ali/recent-activity/" }, OWNER],
    ["boş slug", { type: "openProfile", url: "https://www.linkedin.com/in/" }, OWNER],
  ]) {
    const bg = loadBg();
    assert.equal(await bg.send(msg, sender), null, label);
    assert.equal(bg.created.length, 0, label);
  }
});

test("closeTab: sahip olmayan sekme başkasının sekmesini kapatamaz", async () => {
  const bg = loadBg();
  await bg.send({ type: "openProfile", url: PROFILE }, OWNER);
  const stranger = { frameId: 0, id: "ext-id", tab: { id: 99, url: "https://www.linkedin.com/mynetwork/" } };
  await bg.send({ type: "closeTab", tabId: 42 }, stranger);
  assert.equal(bg.removed.length, 0);
  // rastgele tabId da reddedilir (hiç açılmadı)
  await bg.send({ type: "closeTab", tabId: 12345 }, OWNER);
  assert.equal(bg.removed.length, 0);
});

test("closeTab: profil sekmesinin kendisi kendisini kapatabilir", async () => {
  const bg = loadBg();
  await bg.send({ type: "openProfile", url: PROFILE }, OWNER);
  const profileTab = { frameId: 0, id: "ext-id", tab: { id: 42, url: PROFILE } };
  await bg.send({ type: "closeTab" }, profileTab);
  assert.deepEqual(bg.removed, [42]);
});

test("onRemoved: sekme kapanınca sahiplik temizlenir, sonra kapatma isteği reddedilir", async () => {
  const bg = loadBg();
  await bg.send({ type: "openProfile", url: PROFILE }, OWNER);
  bg.fireRemoved(42);
  await bg.send({ type: "closeTab", tabId: 42 }, OWNER);
  assert.equal(bg.removed.length, 0);
});

test("openProfile: tabs.create reddederse null döner, sahiplik bırakılamaz", async () => {
  const bg = loadBg({ tabCreate: () => { throw new Error("no tabs"); } });
  assert.equal(await bg.send({ type: "openProfile", url: PROFILE }, OWNER), null);
  await bg.send({ type: "closeTab", tabId: 42 }, OWNER);
  assert.equal(bg.removed.length, 0);
});
