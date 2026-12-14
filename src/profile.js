// --- Yeni sekmede açılan profilde davet otomatik gönderilir ---
// Üstteki alanda gerçek kartı sayfada olmayan bir kişinin "Bağlantı kur"una basınca profil yeni sekmede açılır.
// Eklenti orada bağlantı kurar ve "Not olmadan gönder"e basar. SADECE o tıklamayla açılan sekmede çalışır:
// tıklamada bir "pendingConnect" kaydı bırakılır (90 sn geçerli, tek kullanımlık), başka profillere dokunmaz.
// Kimlik = TAM normalize profil yolu: sorgu/parça/son eğik çizgi yok sayılır, ad-karşılaştırması/önek/alt-dizge
// yedeği YOKTUR (aynı/örtüşen isimli başka kişi yanlışlıkla onaylanmasın diye). Adres hiç tutmazsa hiçbir şey yapılmaz.

function toast(text) {
  let el = document.getElementById("ob-toast");
  if (!el) {
    el = document.createElement("div");
    el.id = "ob-toast";
    el.style.cssText = "position:fixed;left:50%;bottom:24px;transform:translateX(-50%);z-index:2147483647;background:#191919;color:#fff;padding:10px 16px;border-radius:20px;font:600 14px -apple-system,system-ui,'Segoe UI',sans-serif;box-shadow:0 6px 24px rgba(0,0,0,.35)";
    document.body.append(el);
  }
  el.textContent = text;
}

async function autoProfile() {
  const { pendingConnect: p } = await chrome.storage.local.get("pendingConnect");
  if (!p || Date.now() - p.t > 90000) return;
  const want = profilePath(p.url); // beklenen profilin TAM yolu (yoksa/geçersizse hiç çalışma)
  if (!want) return;
  const onTarget = () => profilePath(location.href) === want; // SPA'da adres her beklemede yeniden denetlenir
  if (!onTarget()) return; // bu sekme o kişi değil: başka profile elle geçildiyse/yanlış açıldıysa dokunma
  await chrome.storage.local.remove("pendingConnect"); // tek kullanımlık
  toast("Otomatik Bağlan: davet gönderiliyor…");

  // Sonucu bildir (ana sekme bekliyor). Eklentinin açtığı sekme ise kendisi kapatılır.
  const report = async (good, text) => {
    toast(text);
    await chrome.storage.local.set({ connectResult: { url: "https://www.linkedin.com" + want, ok: good, t: Date.now() } });
    if (p.auto) setTimeout(() => chrome.runtime.sendMessage({ type: "closeTab" }).catch(() => {}), good ? 700 : 1500);
    else if (good) setTimeout(() => window.close(), 1500); // elle tıklanıp açılan sekme: izin yoksa tarayıcı kapatmaz, zararsız
  };

  // Profilin ÜST kartındaki Bağlan. Konum tek başına yeterli değil: aday, profil başlığını (main h1) içeren
  // üst kartın içinde olmalı VE o kartta tek Bağlan adayı bulunmalı; "Bunları da görüntüleyenler" gibi başka
  // kişilerin kartları başlığı içermez, üstte bile olsalar elenir. Belirsizse (0 ya da >1) hiçbiri tıklanmaz.
  const topY = (x) => x.getBoundingClientRect().top + scrollY;
  const isProfileConnect = (x) => isConnect(x) || /custom-invite/.test(x.getAttribute("href") || "");
  const headerOf = (x) => {
    const main = document.querySelector("main"), h1 = main?.querySelector("h1");
    if (!main || !h1 || !x?.parentElement) return null;
    // Üst kart genelde bir <section>'dır: adayın en yakın section atası başlığı içermiyorsa aday başka
    // bölümündür (ör. başlığa yakın bir öneri kartı, ikisi ortak bir üst div'i paylaşsa bile) -> elenir.
    for (let e = x.parentElement; e && e !== main; e = e.parentElement) {
      if (e.tagName === "SECTION") return e.contains(h1) ? e : null;
    }
    for (let e = x.parentElement; e && e !== main; e = e.parentElement) if (e.contains(h1)) return e;
    return null;
  };
  const findTop = () => {
    const valid = [...document.querySelectorAll("main button,main [role=menuitem],main a")]
      .filter((x) => isProfileConnect(x) && topY(x) < 800)
      .filter((x) => { const h = headerOf(x); return h && [...h.querySelectorAll("button,[role=menuitem],a")].filter(isProfileConnect).length === 1; });
    return valid.length === 1 ? valid[0] : null;
  };
  const pendingNow = () => /beklemede|pending|daveti geri çek|withdraw/i.test((document.querySelector("main")?.innerText || "").slice(0, 2500));
  const aborted = () => report(false, "Otomatik Bağlan: profil değişti, işlem iptal edildi (elle dene)");

  let btn = null;
  for (let i = 0; i < 100 && !btn; i++) { btn = findTop(); if (!onTarget()) return aborted(); if (!btn) await sleep(80); } // üst kart yüklensin
  if (!btn) { // Bağlan ana düğme değilse üst karttaki "Daha fazla" menüsünde olabilir
    if (!onTarget()) return aborted();
    const more = [...document.querySelectorAll("main button")].find((x) => topY(x) < 800 && headerOf(x) && /daha fazla|more actions|^more$/i.test((x.getAttribute("aria-label") || "") + " " + (x.innerText || "")));
    if (more) {
      more.click(); await sleep(250);
      if (!onTarget()) return aborted();
      const h = headerOf(more);
      const inHeader = h ? [...h.querySelectorAll("[role=menuitem],button,a")].filter(isProfileConnect) : [];
      btn = findTop() || (inHeader.length === 1 ? inHeader[0] : null);
    }
  }
  if (!onTarget()) return aborted();
  if (!btn) return report(false, "Otomatik Bağlan: Bağlantı kur butonu bulunamadı (elle dene)");

  // Sayfa tam canlanmadan yapılan ilk tıklama yutulabiliyor: etki görene kadar (en çok 5 kez) tıklamayı tekrarla.
  // Her denemeden önce adres TAM hedef profil mi, düğme hâlâ bağlı+aynı üst kartta mı diye yeniden denetlenir
  // (SPA geçişi/LinkedIn'in düğmeyi geri dönüştürmesi yanlış kişiye tıklama yaratmasın).
  let done = pendingNow(); // zaten bekliyorsa (davet önceden gitmiş) tekrar tıklama
  for (let attempt = 1; attempt <= 5 && !done; attempt++) {
    if (attempt > 1) toast(`Otomatik Bağlan: yeniden deniyor (${attempt}/5)…`);
    if (!onTarget()) return aborted();
    btn = btn.isConnected && isProfileConnect(btn) && headerOf(btn) && topY(btn) < 800 ? btn : findTop();
    if (!btn || !onTarget()) return btn ? aborted() : report(false, "Otomatik Bağlan: Bağlantı kur butonu bulunamadı (elle dene)");
    btn.click();
    for (let i = 0; i < 28 && !done; i++) { // her denemede ~1,4 sn bekle
      await sleep(50);
      if (!onTarget()) return aborted(); // beklerken profil değiştiyse ne gönder düğmesi ne "beklemede" yazısı yeni sayfadan okunur
      const send = noteSendBtn(); // "Davetinize not eklensin mi?" (gölge DOM dahil)
      if (send) { send.click(); await sleep(500); done = true; break; }
      if (pendingNow()) done = true;
    }
  }
  if (!done) return report(false, "Otomatik Bağlan: davet gitmedi (elle dene)");

  // Kaydet: sayaç ve önbellek (üstteki alandaki kart "Gönderildi" olsun)
  const { sent = [], people = {} } = await chrome.storage.local.get(["sent", "people"]);
  for (const k of Object.keys(people)) if (sameProfile(k, want)) people[k].sent = true;
  await chrome.storage.local.set({ sent: [...sent.filter((t) => Date.now() - t < 7 * DAY), Date.now()], people });
  await report(true, "Otomatik Bağlan: davet gönderildi ✓");
}

// Başka sekme (ör. profil sekmesi) davet gönderince buradaki durumu da güncelle
chrome.storage.onChanged.addListener((ch, area) => {
  if (area !== "local") return;
  if (ch.sent) refresh();
  if (!ch.people) return;
  for (const [k, v] of Object.entries(ch.people.newValue || {})) {
    if (!v.sent) continue;
    if (cache[k]) cache[k].sent = true; // yoksa sonraki kayıtta bizim eski halimiz üzerine yazar
    const e = byUrl.get(canonicalProfileUrl(k) || k); // anahtar kanonik biçimde tutulur; eski biçimler de eşleşsin
    if (e && !e.sent) {
      e.sent = true;
      e.clone.style.opacity = ".55";
      const cb = [...e.clone.querySelectorAll("button")].find((x) => isConnect(x));
      if (cb) { cb.textContent = "Gönderildi"; cb.disabled = true; }
      set({});
    }
  }
});
if (!onGrow()) autoProfile().catch((e) => console.error("[Otomatik Bağlan]", e));

addEventListener("resize", () => render());
chrome.storage.local.get(["min", "cap", "dry", "pos", "people"]).then((v) => {
  cache = v.people || {};
  if (v.min) s.min = v.min;
  if (v.cap) s.cap = v.cap;
  if (v.dry !== undefined) s.dry = v.dry;
  if (v.pos) moveTo(v.pos.l, v.pos.b);
  render();
  refresh();
  if (onGrow()) restoreWhenReady(); // sayfa yenilenince önceki bulunanlar geri gelir
});
