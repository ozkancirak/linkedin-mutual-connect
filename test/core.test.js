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
const { CONNECT, mutualCount, isConnect, recordSent, profilePath, canonicalProfileUrl, sameProfile } = vm.runInNewContext(src + "\n;({ CONNECT, mutualCount, isConnect, recordSent, profilePath, canonicalProfileUrl, sameProfile })", { chrome, URL });

// Bir DOM düğmesini taklit eder: etiketi (aria-label) ve görünen yazısı
const btn = (aria, text) => ({ getAttribute: () => aria, innerText: text });

test("CONNECT: Bağlan butonunu tanır", () => {
  assert.ok(CONNECT.test("Invite Hakan Gençoğlu to connect"));
  assert.ok(CONNECT.test("Connect"));
  assert.ok(CONNECT.test("Bağlantı kur"));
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
