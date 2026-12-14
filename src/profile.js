// --- Yeni sekmede açılan profilde davet otomatik gönderilir ---
// Üstteki alanda gerçek kartı sayfada olmayan bir kişinin "Bağlantı kur"una basınca profil yeni sekmede açılır.
// Eklenti orada bağlantı kurar ve "Not olmadan gönder"e basar. SADECE o tıklamayla açılan sekmede çalışır:
// tıklamada o profilin anahtarına ("pendingConnect:<profil yolu>", 90 sn geçerli, tek kullanımlık) bir kayıt bırakılır;
// her profil sekmesi yalnız kendi anahtarını okur/tüketir: başka profilin bekleyen kaydı ezilmez ya da yanlış sekmede tüketilmez.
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
  const ownPath = profilePath(location.href); // bu sekmenin kendi profili: yalnız kendi anahtarına bakılır
  if (!ownPath) return;
  const ownKey = pendingKey(ownPath);
  const { [ownKey]: p } = await chrome.storage.local.get(ownKey);
  if (!p) { await sweepPending(); return; } // bu profile ait bekleyen iş yok: başka profile dokunma
  if (Date.now() - p.t > PENDING_TTL) { await chrome.storage.local.remove(ownKey); await sweepPending(); return; } // süresi dolmuş: tüketme, temizle
  const want = profilePath(p.url); // beklenen profilin TAM yolu (yoksa/geçersizse hiç çalışma)
  if (!want || want !== ownPath) return; // kendi anahtarındaki kayıt başka profili gösteriyorsa dokunma (tüketme de silme)
  const onTarget = () => profilePath(location.href) === want; // SPA'da adres her beklemede yeniden denetlenir
  if (!onTarget()) return; // bu sekme o kişi değil: başka profile elle geçildiyse/yanlış açıldıysa dokunma
  await chrome.storage.local.remove(ownKey); // tek kullanımlık: yalnız kendi kaydım silinir
  await sweepPending(); // süresi dolmuş eski kayıtları temizle (taze başka işlere dokunmaz)
  toast("Otomatik Bağlan: davet gönderiliyor…");

  // Sonucu bildir (ana sekme bekliyor). Eklentinin açtığı sekme ise kendisi kapatılır.
  const report = async (good, text, extra = {}) => {
    toast(text);
    await chrome.storage.local.set({ [resultKey(want)]: { url: "https://www.linkedin.com" + want, ok: good, t: Date.now(), ...(p.run ? { run: p.run } : {}), ...extra } });
    if (p.auto) setTimeout(() => chrome.runtime.sendMessage({ type: "closeTab" }).catch(() => {}), good ? 700 : 1500);
    else if (good) setTimeout(() => window.close(), 1500); // elle tıklanıp açılan sekme: izin yoksa tarayıcı kapatmaz, zararsız
  };

  // Otomatik işte Durdur: ana sekme "cancelledRun"a bu işin token'ını yazar. Her tıklama öncesi yeniden okunur;
  // elle açılan işte run olmadığı için denetlenmez (manuel eyleme karışılmaz). Yeni turun token'ı farklıdır.
  const jobCancelled = async () => {
    if (!p.auto || !p.run) return false;
    const { cancelledRun } = await chrome.storage.local.get("cancelledRun");
    return cancelledRun === p.run;
  };
  const cancelled = () => report(false, "Otomatik Bağlan: Durduruldu, işlem iptal edildi", { cancelled: true, why: "Durduruldu; işlem iptal edildi, davet gönderilmedi" });
  if (await jobCancelled()) return cancelled(); // sekme yüklenirken Durdur'a basılmışsa hiç tıklama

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
  // Onay yalnız TAM hedef profilin üst kartında aranır: sayfanın başka yerindeki (öneri kartları vb.)
  // "pending" yazısı ya da eski genel metin taraması başarı sayılmaz. Üst kart = h1'i içeren ilk section
  // (yoksa Bağlan adayının başlık kartı); düğme o kartta Beklemede/Pending'e dönmüşse onay vardır.
  const topSection = () => {
    const main = document.querySelector("main"), h1 = main?.querySelector("h1");
    if (!main || !h1) return null;
    for (let e = h1.parentElement; e && e !== main; e = e.parentElement) if (e.tagName === "SECTION") return e.contains(h1) ? e : null;
    for (let e = h1.parentElement; e && e !== main; e = e.parentElement) if (e.contains(h1)) return e;
    return null;
  };
  const pendingInTop = (btnArg = null) => {
    const scopes = new Set();
    const sec = topSection(); if (sec) scopes.add(sec);
    const hdr = btnArg ? headerOf(btnArg) : null; if (hdr) scopes.add(hdr);
    for (const s of scopes) {
      const cand = s.querySelectorAll ? [...s.querySelectorAll("button,[role=button],a,[role=menuitem]")] : [];
      if (cand.some(isPendingBtn)) return true;
    }
    return !!btnArg && isPendingBtn(btnArg);
  };
  const aborted = () => report(false, "Otomatik Bağlan: profil değişti, işlem iptal edildi (elle dene)");

  let btn = null;
  for (let i = 0; i < 100 && !btn; i++) { btn = findTop(); if (!onTarget()) return aborted(); if (await jobCancelled()) return cancelled(); if (!btn) await sleep(80); } // üst kart yüklensin
  if (!btn) { // Bağlan ana düğme değilse üst karttaki "Daha fazla" menüsünde olabilir
    if (!onTarget()) return aborted();
    const more = [...document.querySelectorAll("main button")].find((x) => topY(x) < 800 && headerOf(x) && /daha fazla|more actions|^more$/i.test((x.getAttribute("aria-label") || "") + " " + (x.innerText || "")));
    if (more) {
      if (await jobCancelled()) return cancelled();
      more.click(); await sleep(250);
      if (!onTarget()) return aborted();
      if (await jobCancelled()) return cancelled();
      const h = headerOf(more);
      const inHeader = h ? [...h.querySelectorAll("[role=menuitem],button,a")].filter(isProfileConnect) : [];
      btn = findTop() || (inHeader.length === 1 ? inHeader[0] : null);
    }
  }
  if (!onTarget()) return aborted();
  // Tıklamadan önce üst kartta zaten Beklemede varsa davet önceden gitmiş demektir: tıklanmaz, yeni gönderim sayılmaz.
  if (pendingInTop(btn)) return report(false, "Otomatik Bağlan: bu kişide bekleyen davet zaten var; yeni gönderim sayılmadı", { preexisting: true, why: "Bu kişide bekleyen davet zaten var; yeni gönderim sayılmadı" });
  if (!btn) return report(false, "Otomatik Bağlan: Bağlantı kur butonu bulunamadı (elle dene)");

  // Bağlan'a BİR kez basılır. Sonuç belirsizse ikinci tıklama/profil yeniden denemesi YOKTUR (çoğaltma riski):
  // tıklama yutulsa bile onay (üst kartta Beklemede) görülmeden sayılmaz, kullanıcı LinkedIn'de kontrol eder.
  // Her beklemede adres TAM hedef profil mi diye yeniden denetlenir (SPA geçişi yanlış kişiye tıklama yaratmasın).
  if (!onTarget()) return aborted();
  btn = btn.isConnected && isProfileConnect(btn) && headerOf(btn) && topY(btn) < 800 ? btn : findTop();
  if (!btn || !onTarget()) return btn ? aborted() : report(false, "Otomatik Bağlan: Bağlantı kur butonu bulunamadı (elle dene)");
  if (pendingInTop(btn)) return report(false, "Otomatik Bağlan: bu kişide bekleyen davet zaten var; yeni gönderim sayılmadı", { preexisting: true, why: "Bu kişide bekleyen davet zaten var; yeni gönderim sayılmadı" });
  if (await jobCancelled()) return cancelled(); // son denetim: tıklama ile aynı görevde, arada bekleme yok
  btn.click();
  let confirmed = false, dialogClicked = false;
  for (let i = 0; i < 60 && !confirmed; i++) { // ~3 sn: doğrudan Beklemede ya da "not ekle" penceresi
    await sleep(50);
    if (!onTarget()) return aborted(); // beklerken profil değiştiyse ne gönder düğmesi ne "beklemede" yazısı yeni sayfadan okunur
    if (pendingInTop(btn)) { confirmed = true; break; }
    if (await jobCancelled()) return cancelled(); // pencere onayı öncesi Durdur: gönder'e basma (davet henüz gitmedi)
    const send = noteSendBtn(); // "Davetinize not eklensin mi?" (gölge DOM dahil)
    if (send) { send.click(); dialogClicked = true; break; }
  }
  for (let i = 0; i < 60 && dialogClicked && !confirmed; i++) { // gönderden sonra da üst kartta Beklemede beklenir; ikinci tıklama yok. İptal denetimi yok: yalnız gözlem sürer, belirsiz sonuç yeniden denenebilir olmaz
    await sleep(50);
    if (!onTarget()) return aborted();
    if (pendingInTop(btn)) confirmed = true;
  }
  if (!confirmed) {
    if (limitHit()) return report(false, "Otomatik Bağlan: LinkedIn davet limitine ulaştı; davet sayılmadı", { limit: true, why: "LinkedIn davet limitine ulaştı; davet sayılmadı" });
    const why = "Davet sonucu doğrulanamadı" + (dialogClicked ? " ('Not olmadan gönder'e basıldı ama bu kişide Beklemede/Pending görülmedi)" : " (tıklamaya rağmen bu kişide Beklemede/Pending görülmedi)") + "; sayaç artırılmadı ve otomatik yeniden denenmedi. LinkedIn'de kontrol et";
    return report(false, "Otomatik Bağlan: " + why, { uncertain: true, why });
  }

  // Kaydet: önbellek (üstteki alandaki kart "Gönderildi" olsun) burada, sayaç recordSent() ile (arka plan kuyruğu).
  // "sent"i burada doğrudan yazmak başka sekmenin sayaç yazımını eski diziyle ezerdi.
  const { people = {} } = await chrome.storage.local.get("people");
  for (const k of Object.keys(people)) if (sameProfile(k, want)) people[k].sent = true;
  await chrome.storage.local.set({ people });
  await recordSent();
  await report(true, "Otomatik Bağlan: davet gönderildi ✓");
}

// Başka sekme (ör. profil sekmesi) davet gönderince buradaki önbellek durumu da güncelle.
// Sayaçlar (today/week) panel.js'teki onChanged dinleyicisiyle tazelenir; burada yalnız "people" bakılır.
chrome.storage.onChanged.addListener((ch, area) => {
  if (area !== "local") return;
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
