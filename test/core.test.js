// Bağımlılıksız birim testleri: `node --test`
// src/core.js sayfaya dokunmadan yüklenebilen saf fonksiyonlar içerir; burada onları sanal bir ortamda çalıştırıyoruz.
const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");

const src = fs.readFileSync(path.join(__dirname, "..", "src", "core.js"), "utf8");
// Üst düzey `const`lar sanal ortamın global nesnesine yazılmaz, o yüzden sonda bir ifadeyle dışarı veriyoruz.
// Sahte chrome.storage: sayaç yardımcıları gerçek depolama olmadan denenir
const store = {};
const chrome = { storage: { local: { get: async (k) => ({ [k]: store[k] }), set: async (o) => Object.assign(store, o) } } };
const BODY = { tagName: "BODY" }; // cardOf'un BODY durağı için sahte gövde
const { CONNECT, CARD_ACTIONS, connectActions, cardOf, mutualCount, isConnect, recordSent, profilePath, canonicalProfileUrl, sameProfile } = vm.runInNewContext(
  src + "\n;({ CONNECT, CARD_ACTIONS, connectActions, cardOf, mutualCount, isConnect, recordSent, profilePath, canonicalProfileUrl, sameProfile })",
  { chrome, URL, document: { body: BODY } },
);

// Bir DOM düğmesini taklit eder: etiketi (aria-label) ve görünen yazısı
const btn = (aria, text) => ({ getAttribute: () => aria, innerText: text });

test("CONNECT: Bağlan butonunu tanır", () => {
  assert.ok(CONNECT.test("Invite Hakan Gençoğlu to connect"));
  assert.ok(CONNECT.test("Connect"));
  assert.ok(CONNECT.test("Connect with Hakan Gençoğlu"));
  assert.ok(CONNECT.test("Bağlantı kur"));
  assert.ok(CONNECT.test("Bağlantı kur: Hakan Gençoğlu"));
  assert.ok(CONNECT.test("Hakan Gençoğlu ile bağlantı kur"));
  assert.ok(CONNECT.test("Hakan adlı kullanıcıyı bağlantı kurmaya davet et"));
});

test("isConnect: etiket ya da görünen yazıdan biri yeter", () => {
  // Türkçede etiket genel olabilir, görünen yazı "Bağlantı kur"
  assert.ok(isConnect(btn("Hakan adlı kullanıcıya davet gönder", "Bağlantı kur")));
  assert.ok(isConnect(btn("Invite Eda to connect", "")));
  assert.ok(isConnect(btn("", "Connect")));
});

test("isConnect: diğer butonları tanımaz", () => {
  assert.ok(!isConnect(btn("", "Mesaj")));
  assert.ok(!isConnect(btn("", "Pending")));
  assert.ok(!isConnect(btn("", "Beklemede")));
  assert.ok(!isConnect(btn("Beklemede", "Gönderildi")));
  assert.ok(!isConnect(btn("", "Bağlantılar"))); // menü bağlantısı, "bağlantı kur" değil
  assert.ok(!isConnect(btn("", "Not olmadan gönder")));
  assert.ok(!isConnect(btn("Ali ile bağlantı kurmayı bırak", ""))); // çıpalı: "...kurmayı bırak" Bağlan değildir
  assert.ok(!isConnect(btn("", "Connect with"))); // yarım etiket
});

test("isConnect: çok satırlı etiket tek satıra iner, iç yazı yoksa textContent yedeğe bakılır", () => {
  assert.ok(isConnect(btn("Connect\n  with Ada", "")));
  assert.ok(isConnect(btn("", "Bağlantı\nkur")));
  assert.ok(isConnect({ getAttribute: () => null, textContent: "Bağlantı kur" }));
  assert.ok(isConnect({ getAttribute: () => "Connect with Ada\nYılmaz", innerText: "", textContent: "" }));
  assert.ok(!isConnect({ getAttribute: () => null, textContent: "Mesaj" }));
});

// cardOf/connectActions için en küçük sahte öğeler: eylem listesi seçiciye bakmadan döner (CARD_ACTIONS ayrıca doğrulanır)
const fakeAction = (label, rects = [{}]) => ({
  getAttribute: () => null, innerText: label, textContent: label,
  getClientRects: () => rects, parentElement: null,
});
const fakeNode = (tagName, innerText, actions) => ({
  tagName, innerText, parentElement: null, querySelectorAll: () => actions,
});

test("connectActions: yalnız <button> değil [role=button] ve custom-invite bağlantısını da tanır", () => {
  assert.equal(CARD_ACTIONS, 'button,[role="button"],a[href*="/custom-invite"]');
  const root = fakeNode("DIV", "", [
    fakeAction("Connect"), // <button>
    fakeAction("Connect with Ada"), // [role="button"]
    fakeAction("Bağlantı kur"), // custom-invite <a>
    fakeAction("Mesaj"), // bağlan değil: elenir
  ]);
  assert.deepEqual([...connectActions(root)].map((a) => a.innerText), ["Connect", "Connect with Ada", "Bağlantı kur"]);
});

test("cardOf: gizli ikinci Bağlan belirsizlik sayılmaz; iki görünür Bağlan kartı reddeder", () => {
  const visible = fakeAction("Connect");
  const hidden = fakeAction("Connect", []); // getClientRects boş = gizli
  const card = fakeNode("DIV", "Ada\n3 mutual connections", [visible, hidden]);
  visible.parentElement = card; hidden.parentElement = card;
  assert.equal(cardOf(visible), card); // gizli kopya sayılmadı

  const second = fakeAction("Connect with Ada");
  const crowded = fakeNode("DIV", "Ada\n3 mutual connections", [visible, second]);
  visible.parentElement = crowded; second.parentElement = crowded;
  assert.equal(cardOf(visible), null); // iki görünür Bağlan: hangi kişinin kartı belirsiz
});

test("cardOf: tırmanış MAIN sınırında durur (MAIN'in ortak metni kart sayılmaz)", () => {
  const btnEl = fakeAction("Connect");
  const inner = fakeNode("DIV", "Ada", [btnEl]);
  const main = fakeNode("MAIN", "Ada\n3 mutual connections", [btnEl]);
  btnEl.parentElement = inner; inner.parentElement = main; main.parentElement = BODY;
  assert.equal(cardOf(btnEl), null);

  const card = fakeNode("DIV", "Ada\n3 mutual connections", [btnEl]);
  btnEl.parentElement = card; card.parentElement = main;
  assert.equal(cardOf(btnEl), card); // MAIN öncesi kart yine bulunur
});

test("mutualCount: sayı yazan metinler", () => {
  assert.equal(mutualCount("12 mutual connections"), 12);
  assert.equal(mutualCount("Eda and 5 other mutual connections"), 6); // adı geçen kişi + 5 diğeri
  assert.equal(mutualCount("İsmail ve 334 diğer ortak bağlantı"), 335); // Türkçe arayüz
  assert.equal(mutualCount("Durmuş ve 273 diğer ortak bağlantı"), 274);
});

test("mutualCount: sayı yazmayan metinler", () => {
  assert.equal(mutualCount("Eda is a mutual connection"), 1);
  assert.equal(mutualCount("Eda ortak bağlantı"), 1);
});

test("mutualCount: ortak bağlantı olmayan metinler", () => {
  assert.equal(mutualCount("Based on your profile"), 0);
  assert.equal(mutualCount("Son faaliyetlerinize göre tanıyabileceğiniz kişiler"), 0);
  assert.equal(mutualCount(""), 0);
});

test("recordSent: yeni zamanı ekler, 7 günden eskileri atar", async () => {
  const now = Date.now();
  store.sent = [now - 8 * 864e5, now - 1000]; // biri kayan 7 günün dışında
  await recordSent();
  assert.equal(store.sent.length, 2);
  assert.equal(store.sent[0], now - 1000);
  assert.ok(store.sent[1] >= now);
});

test("profilePath: sorgu/parça/son eğik çizgi ve büyük/küçük harf yok sayılır, adres kanoniğe iner", () => {
  assert.equal(profilePath("https://www.linkedin.com/in/Ali-Yilmaz/?trk=abc#top"), "/in/ali-yilmaz");
  assert.equal(profilePath("https://linkedin.com/in/ali-yilmaz"), "/in/ali-yilmaz");
  assert.equal(profilePath("/in/ali-yilmaz/"), "/in/ali-yilmaz");
  assert.equal(canonicalProfileUrl("https://www.linkedin.com/in/ALI-YILMAZ/?x=1#y"), "https://www.linkedin.com/in/ali-yilmaz");
  assert.ok(sameProfile("https://www.linkedin.com/in/ali-yilmaz?trk=1", "https://www.linkedin.com/in/Ali-Yilmaz/#x"));
});

test("profilePath: profil olmayan ve yabancı adresler reddedilir", () => {
  for (const u of [
    "https://www.linkedin.com/company/acme",
    "https://www.linkedin.com/feed/",
    "https://www.linkedin.com/in/",
    "https://www.linkedin.com/in/ali/recent-activity/",
    "https://www.linkedin.com/in/ali/details/",
    "https://evil-linkedin.com/in/ali",
    "https://www.linkedin.com.evil.com/in/ali",
    "t:Ali Yılmaz|Mühendis",
    "",
    null,
    undefined,
  ]) assert.equal(profilePath(u), null, String(u));
  assert.equal(canonicalProfileUrl("https://www.linkedin.com/feed/"), null);
});

test("sameProfile: örtüşen kısa adlar farklı kişidir, ad benzerliği kimlik sayılmaz", () => {
  assert.ok(!sameProfile("https://www.linkedin.com/in/ali", "https://www.linkedin.com/in/ali-yilmaz"));
  assert.ok(!sameProfile("https://www.linkedin.com/in/ali-yilmaz-1a2b3c", "https://www.linkedin.com/in/ali-yilmaz"));
  assert.ok(!sameProfile("https://www.linkedin.com/in/ali-yilmaz", ""));
  assert.ok(!sameProfile(null, "https://www.linkedin.com/in/ali-yilmaz"));
  assert.ok(!sameProfile("https://www.linkedin.com/company/acme", "https://www.linkedin.com/company/acme"));
});
