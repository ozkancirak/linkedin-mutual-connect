// --- Gönderim hızı: seri, mola yok. Sadece iki davet arası kısa rastgele bekleme (ms) ---
const GAP = [450, 1000];
// Gönder düğmesi etiketleri: yalnız bu TAM ifadeler sayılır ("... gönder ..." içeren yazı sayılmaz)
const SEND_LABEL = /^(?:not olmadan gönder|not eklemeden gönder|send without a note|send|gönder)$/i;
// Davet penceresinin TAM başlıkları (TR/EN). Genel "not ekle"/"add a note" yeterli değil.
const INVITE_TITLE = /^(?:davetinize not eklensin mi|add a note to your invitation)\??$/i;
// Davet sonrası TAM bu kişinin düğmesinde görülmesi gereken olumlu onay hâli. Tıklama, düğme/kart kaybolması,
// genel etiket değişimi ya da başka yerdeki "pending" yazısı onay sayılmaz.
const PENDING_LABEL = /^(?:pending|beklemede)$/i;
const WITHDRAW_LABEL = /withdraw|geri çek/i;
const normText = (s) => (s || "").trim().replace(/\s+/g, " ");

// Görünürlük: gerçek tarayıcı API'leri (getComputedStyle + getClientRects); sahte DOM'a düşme yok
const isVisible = (el) => {
  if (!el) return false;
  const cs = getComputedStyle(el);
  return cs.display !== "none" && cs.visibility !== "hidden" && el.getClientRects().length > 0;
};
const isEnabled = (el) => !!el && !el.disabled && el.getAttribute?.("disabled") == null && el.getAttribute?.("aria-disabled") !== "true";
const btnLabels = (x) => [(x.getAttribute?.("aria-label") || ""), (x.innerText || ""), (x.textContent || "")].map(normText).filter(Boolean);
const isPendingBtn = (x) => !!x && btnLabels(x).some((l) => PENDING_LABEL.test(l) || WITHDRAW_LABEL.test(l));

// Davet penceresi yalnız BAŞLIĞINDAN tanınır: aria-label, aria-labelledby hedefi ya da görünür başlık.
// Gövde yazısı (mesaj içeriği dahil davet sorusunu içerse bile) ve genel "not ekle"/"add a note" asla yeterli değil.
const isInviteDialog = (d) => {
  if (INVITE_TITLE.test(normText(d.getAttribute?.("aria-label")))) return true;
  const root = d.getRootNode?.() || document;
  const labelled = (d.getAttribute?.("aria-labelledby") || "").split(/\s+/).filter(Boolean)
    .map((id) => { const el = root.getElementById?.(id) || document.getElementById?.(id); return normText(el?.innerText || el?.textContent); })
    .filter(Boolean);
  if (labelled.some((t) => INVITE_TITLE.test(t)) || INVITE_TITLE.test(labelled.join(" "))) return true;
  return [...d.querySelectorAll("h1,h2,h3,h4,[role=heading]")].some((h) => isVisible(h) && INVITE_TITLE.test(normText(h.innerText || h.textContent)));
};

// "Davetinize not eklensin mi?" penceresindeki notsuz gönder düğmesi (gölge DOM dahil).
// Yalnızca: görünür davet penceresindeki görünür+etkin, etiketi TAM beklenen ifadelerden biri olan düğme.
// Toplam TAM BİR aday olmalı: güçlü+düz karışımı (ayrı düğmeler) dahil birden çok aday belirsizdir, tıklanmaz: null.
// Pencere dışı sayfa kontrolleri ve ilgisiz pencereler (mesaj vb.) asla bakılmaz; sondaki düğmeye düşme yok.
function noteSendBtn() {
  const hits = [];
  for (const d of deepAll(DIALOGS)) {
    if (!isVisible(d) || !isInviteDialog(d)) continue;
    for (const x of d.querySelectorAll("button,[role=button]")) {
      if (!isVisible(x) || !isEnabled(x)) continue;
      if (btnLabels(x).some((l) => SEND_LABEL.test(l))) hits.push(x);
    }
  }
  return hits.length === 1 ? hits[0] : null;
}

// LinkedIn pencereleri ("Davetinize not eklensin mi?" gibi) çoğu zaman GÖLGE DOM içinde çizer (#interop-outlet).
// document.querySelectorAll gölge kökün içine bakamaz, o yüzden pencere ekranda görünür ama bizim için yok olurdu.
// Burada sayfa + gövdenin altındaki tüm gölge kökler birlikte aranır.
function roots() {
  const out = [document];
  const add = (el) => { if (el?.shadowRoot) out.push(el.shadowRoot); };
  add(document.querySelector("#interop-outlet"));
  add(document.querySelector('[data-testid="interop-shadowdom"]'));
  for (const c of document.body.children) add(c);
  return [...new Set(out)];
}
const deepAll = (sel) => roots().flatMap((r) => [...r.querySelectorAll(sel)]);
const DIALOGS = "[role=dialog],[role=alertdialog],dialog[open],.artdeco-modal";

// Açık pencere ya da uyarı yazısı (gitmeyen davetin sebebini anlamak için)
const popupText = () => (deepAll(DIALOGS + ",[role=alert],.artdeco-toast-item")[0]?.innerText || "").trim().replace(/\s+/g, " ");
const limitHit = () => { try { return typeof LIMIT !== "undefined" && LIMIT.test(popupText()); } catch { return false; } };
// Tanı: gitmeyen davetteki pencerenin içini konsola yaz (düğme adları, gölge DOM var mı)
function dialogInfo() {
  const d = deepAll(DIALOGS)[0];
  return {
    pencereVar: !!d,
    gölgeKök: !!document.querySelector("#interop-outlet")?.shadowRoot,
    metin: (d?.innerText || "").trim().replace(/\s+/g, " ").slice(0, 140),
    butonlar: d ? [...d.querySelectorAll("button,[role=button]")].map((x) => (x.getAttribute("aria-label") || "") + " | " + (x.innerText || "").trim()) : [],
  };
}
// Gitmeyen davetten kalan davet penceresini kapat. İlgisiz pencereye dokunma; Escape de basma
// (en üstteki ilgisiz pencereyi kapatırdı).
function closePopups() {
  for (const d of deepAll(DIALOGS)) {
    if (!isVisible(d) || !isInviteDialog(d)) continue;
    const c = d.querySelector('[aria-label*="Kapat" i],[aria-label*="Dismiss" i],[aria-label*="Close" i],.artdeco-modal__dismiss');
    if (c && isVisible(c) && isEnabled(c)) c.click();
  }
}


// Bağlan'a BİR kez basar; davet ancak TAM bu kişinin kartındaki düğme Beklemede/Pending'e dönerse onaylanır
// ("not ekle" penceresi çıkarsa notsuz gönder düğmesine de BİR kez basılır, sonra yine aynı onay beklenir).
// Tıklama, düğme/kart kaybolması, genel etiket değişimi ya da ilgisiz "pending" yazısı onay değildir:
// onay yoksa sonuç belirsizdir (uncertain) ve çağıran taraf sayacı artırmadan/yeniden denemeden bırakır.
// Tıklamadan önce zaten Beklemede ise (preexisting) tıklanmaz ve yeni gönderim sayılmaz.
async function sendOne(b, wait = 2000, isAlive = null) {
  if (!b) return { ok: false, why: "Bağlan düğmesi bulunamadı" };
  // Otomatik turda Durdur: tıklama öncesi iptal. Elle tıklanan kopya düğmesi (wire) isAlive vermez, etkilenmez.
  // Davet henüz gönderilmediyse sonuç "belirsiz" sayılmaz: yeni tur aynı kişiyi güvenle yeniden deneyebilir.
  const cancelledResult = () => ({ ok: false, cancelled: true, why: "Durduruldu: işlem iptal edildi, davet gönderilmedi" });
  if (isAlive && !isAlive()) return cancelledResult();
  const anchor = (() => { try { return typeof cardOf === "function" ? cardOf(b) : null; } catch { return null; } })() || b;
  const pendingHere = () => {
    if (isPendingBtn(b)) return true;
    const scopes = [];
    if (anchor !== b) scopes.push(anchor);
    try { if (typeof cardOf === "function" && b.isConnected) { const c = cardOf(b); if (c && c !== anchor) scopes.push(c); } } catch {}
    return scopes.some((s) => (s.querySelectorAll ? [...s.querySelectorAll("button,[role=button],a")].some(isPendingBtn) : false));
  };
  if (pendingHere()) return { ok: false, preexisting: true, why: "Bu kişide bekleyen davet zaten var; yeni gönderim sayılmadı" };
  try { b.click(); } catch (e) { return { ok: false, why: "Bağlan düğmesine tıklanamadı: " + (e?.message || e) }; }
  const limitResult = () => ({ ok: false, limit: true, why: popupText() });
  const uncertainResult = (dialogClicked) => ({
    ok: false, uncertain: true,
    why: "Davet sonucu doğrulanamadı" + (dialogClicked ? " ('Not olmadan gönder'e basıldı ama bu kişide Beklemede/Pending görülmedi)" : " (tıklamaya rağmen bu kişide Beklemede/Pending görülmedi)") + "; sayaç artırılmadı ve otomatik yeniden denenmedi. LinkedIn'de kontrol et",
  });
  let dialogClicked = false;
  for (let i = 0; i < wait / 40; i++) {
    await sleep(40);
    if (pendingHere()) return { ok: true };
    if (isAlive && !isAlive()) return cancelledResult(); // Bağlan'a basıldı ama pencere onayı öncesi Durdur: gönder'e basma
    if (limitHit()) return limitResult();
    const send = noteSendBtn();
    if (send) { try { send.click(); } catch { return uncertainResult(true); } dialogClicked = true; break; }
  }
  if (!dialogClicked) return uncertainResult(false);
  for (let i = 0; i < wait / 40; i++) { // gönderden sonra da TAM bu kişinin Beklemede'si beklenir; düğmeye ikinci kez basılmaz. Durdur gelse de yalnız gözlem sürer: iptal, belirsiz sonucu yeniden denenebilir yapmaz
    await sleep(40);
    if (pendingHere()) return { ok: true };
    if (limitHit()) return limitResult();
  }
  return uncertainResult(true);
}

// Davet başarısızlığını kopya kartında kalıcı göster: düz metin (güvenli) + role="status" (erişilebilir).
// Düğme yazısı çağıran tarafta kalır ("Limit doldu"/"Doğrulanamadı"/"Beklemede"); burası hata nedenidir.
function showInviteFailure(m, result) {
  const reason = typeof result === "string" ? result : result?.stop?.msg || result?.why;
  if (!reason || !m?.clone || m.sent || result?.cancelled) return; // gönderildi sayılan/iptal edilen karta hata yazılmaz
  if (!m.feedback) {
    m.feedback = document.createElement("p");
    m.feedback.setAttribute("role", "status");
    m.feedback.style.cssText = "margin:4px 8px 8px;color:#8a161a;font-size:12px;line-height:1.4;overflow-wrap:anywhere";
    m.clone.style.flexDirection = "column"; // sarıcı satır yönlü: neden metni kartın altında dursun
    m.clone.append(m.feedback);
  }
  m.feedback.textContent = reason;
  m.feedback.hidden = false;
  m.clone.style.boxShadow = "0 0 0 3px #cc1016";
}

// Önceki hata metnini kaldır (başarıda ya da yeni denemede): kart eski durumuna döner.
function clearInviteFailure(m) {
  if (!m?.feedback) return;
  m.feedback.remove();
  m.feedback = undefined;
  if (m.clone) m.clone.style.flexDirection = "";
}

// Kopyadaki kişiyi "Gönderildi" göster: çerçeveyi kaldır, soluklaştır, düğmeyi kilitle
function markClone(m) {
  clearInviteFailure(m);
  m.clone.style.boxShadow = "";
  m.clone.style.opacity = ".55";
  const cb = [...m.clone.querySelectorAll("button")].find((x) => isConnect(x));
  if (cb) { cb.textContent = "Gönderildi"; cb.disabled = true; }
}

// Önceden bekleyen davet: kopyada "Beklemede" gösterilir ama bizim gönderdiğimiz gibi SAYILMAZ
// (m.sent/m.preexisting ayrı bayrakta durur, sayaç ve kayıt değişmez).
function markClonePending(m) {
  m.clone.style.boxShadow = "";
  m.clone.style.opacity = ".55";
  const cb = [...m.clone.querySelectorAll("button")].find((x) => isConnect(x));
  if (cb) { cb.textContent = "Beklemede"; cb.disabled = true; }
}

// Gönderildi: kaydet, kopyayı soluklaştır, sayaçları güncelle
async function markDone(m) {
  m.sent = true;
  markSentUrl(m.url); // bir daha önerme
  markClone(m);
  await recordSent();
  await refresh();
  pop();
}

// Bir kişiyi profil sekmesinde gönderir: arka plan sekmeyi açar, sekmedeki eklenti Bağlantı kur + "Not olmadan gönder"i
// yapar ve sonucu "connectResult:<profil yolu>" olarak yazar. Burada o sonuç beklenir, bitince sekme kapatılır.
async function viaProfile(m, id) {
  if (!m || m.sent || m.uncertain || m.preexisting) return false; // belirsiz/önceden bekleyen gönderim yeniden denenmez
  const url = canonicalProfileUrl(m.url); // TAM profil adresi değilse sekme açılmaz (ad/konum yedeği yok)
  if (!url) return false;
  // Kayıt kartının (kopyanın) Bağlan düğmesinden çözülen sahip bu adresle aynı olmalı; çelişki/belirsizlikte
  // profil sekmesi hiç açılmaz: ortak bağlantının adresi yanlışlıkla anahtarlanmışsa bile ona davet gitmez.
  const cb = m.clone?.querySelectorAll ? [...m.clone.querySelectorAll("button")].find((x) => isConnect(x)) : null;
  if (cb && !sameProfile(profileUrl(m.clone, cb), url)) return false;
  if (!alive(id)) return false; // Durdur/gate sonrası: sekme hiç açılmaz
  const t0 = Date.now();
  const token = `${t0}-${id}-${Math.random().toString(36).slice(2)}`; // bu işin kimliği: Durdur cancelledRun'a bunu yazar
  profileToken = token;
  const pKey = pendingKey(url), rKey = resultKey(url); // bu profilin kendi anahtarları: diğer bekleyen işler ezilmez/tüketilmez
  const clearPending = async () => { // yalnız hâlâ bizim işimizse sil: yeni turun kaydına (ve başka profile) dokunma
    const cur = (await chrome.storage.local.get(pKey))[pKey];
    if (cur?.t === t0 && cur?.run === token) await chrome.storage.local.remove(pKey);
  };
  await chrome.storage.local.set({ [pKey]: { url, t: t0, auto: true, run: token } });
  await sweepPending(); // süresi dolmuş eski kayıtları temizle (kendi taze kaydına dokunmaz)
  if (!alive(id)) { await clearPending(); return false; } // kayıt yazılırken Durdur: sekme açma
  clearInviteFailure(m); // yeni deneme: önceki hata metni temizlenir (sonuç başarısızsa yenisi yazılır)
  const res = await chrome.runtime.sendMessage({ type: "openProfile", url }).catch(() => null);
  if (!res) { console.warn("[Otomatik Bağlan] sekme açılamadı: eklentiyi chrome://extensions sayfasında yeniden yükle"); await clearPending(); return false; }
  if (!alive(id)) { // sekme açılırken Durdur: bekleme sonucunu belirsiz sayma, sekmeyi kapat
    chrome.runtime.sendMessage({ type: "closeTab", tabId: res.tabId }).catch(() => {});
    await clearPending();
    return false;
  }
  let ok = false, result = null;
  for (let i = 0; i < 160 && alive(id); i++) { // en çok ~40 sn
    await sleep(250);
    const { [rKey]: r } = await chrome.storage.local.get(rKey); // yalnız bu profilin sonucu; run varsa bu işin sonucu olmalı
    if (r && sameProfile(r.url, url) && r.t >= t0 && (!r.run || r.run === token)) { result = r; ok = r.ok; break; }
  }
  if (result?.cancelled) { /* Durdur profil sekmesinde görüldü: davet gönderilmedi, kişi belirsiz işaretlenmez */ }
  else if (result?.preexisting) { m.preexisting = true; m.why = result.why || "Bu kişide bekleyen davet zaten var; yeni gönderim sayılmadı"; }
  else if (result?.uncertain) { m.uncertain = true; m.why = result.why || "Davet sonucu doğrulanamadı; sayaç artırılmadı ve otomatik yeniden denenmedi. LinkedIn'de kontrol et"; }
  else if (!result && alive(id)) { m.uncertain = true; m.why = "Davet sonucu doğrulanamadı (profil sonucu alınamadı); sayaç artırılmadı ve otomatik yeniden denenmedi. LinkedIn'de kontrol et"; }
  // !result ve !alive: tur iptal edildi, sonuç alınamadan döngüden çıkıldı: belirsiz işaretleme yok (yeni tur güvenle dener)
  chrome.runtime.sendMessage({ type: "closeTab", tabId: res.tabId }).catch(() => {});
  return ok;
}

// --- Ana döngü: "Bul ve gönder" ---
// Daha önce sayfa sonuna kadar tarandıysa taramaz, bulunanlara direkt gönderir.
// Taranmadıysa taramayla gönderim AYNI ANDA yürür: bir kişi bulunur bulunmaz sıradaki davet gider,
// taramanın bitmesi beklenmez. Gönderen hep o an bulunanlar arasında ortağı en çok olanı seçer.
async function run() {
  const id = ++runId;
  const page = location.pathname;
  const active = () => alive(id) && onGrow() && location.pathname === page;
  // Durumu sadece bu tur hâlâ güncelse yaz: Durdur'a basılmış eski tur, yeni turun durumunu ezmesin
  const done = (o) => id === runId && set(o);
  set({ status: "running", msg: "" });
  let scanning = !scanned; // tarama hâlâ sürüyor mu
  if (scanning) scan(true, id).finally(() => { scanning = false; }); // hata verse de bayrak düşer, yoksa döngü sonsuza dek bekler
  else {
    if (!marks.some((m) => !m.sent && !m.uncertain && !m.preexisting)) return done({ status: "idle", msg: "Gönderilecek kişi yok" });
    box.scrollIntoView({ block: "start", behavior: "instant" }); // gönderimi üstteki alandan izle
  }

  // Bir kişiyi dener. "" = gitti, "LIMIT" = LinkedIn limit uyarısı verdi, başka yazı = gitmedi (sebep)
  const attempt = async (m, retry) => {
    clearInviteFailure(m); // yeni deneme: önceki hata metni temizlenir (başarısızsa yenisi gösterilir)
    const b = liveBtnFor(m); // saklı düğme ancak kartı hâlâ TAM bu kişiyi gösteriyorsa; yoksa TAM adresle taze arama
    if (!b) { showInviteFailure(m, "Kart sayfada bulunamadı"); return "kart sayfada bulunamadı"; } // kayıttan geri gelmiş/adresi belirsiz, bu sayfada güvenle tıklanamaz
    if (!scanning) m.clone.scrollIntoView({ block: "nearest", behavior: "smooth" }); // tarama sürerken sayfayı oynatma
    m.clone.style.boxShadow = "0 0 0 3px #057642"; // şu an gönderilen
    if (retry) b.scrollIntoView({ block: "center", behavior: "instant" }); // 2. tur: kartı görünür yapıp yavaşça dene
    const r = await sendOne(b, retry ? 3500 : 2000, () => active());
    if (r.cancelled) { m.clone.style.boxShadow = ""; closePopups(); return "CANCELLED"; } // Durdur: başarısız da sayılmaz; onaysız açık davet penceresi kapatılır, yeni tur yeniden deneyebilir
    if (!r.ok) {
      m.clone.style.boxShadow = "0 0 0 3px #cc1016"; // kırmızı: gitmedi/doğrulanamadı
      console.warn("[Otomatik Bağlan] gitmedi:", { kişi: m.url, sebep: r.why || "buton tepki vermedi", durum: r.preexisting ? "önceden beklemede" : r.uncertain ? "doğrulanamadı" : undefined, buton: b.outerHTML?.slice(0, 220), gizli: !isVisible(b), pasif: !!(b.disabled || b.getAttribute("aria-disabled")), denemeTuru: retry ? 2 : 1, pencere: dialogInfo() });
      if (r.limit || LIMIT.test(r.why)) { showInviteFailure(m, r.why || "LinkedIn davet limitine ulaştı"); return "LIMIT"; }
      if (r.preexisting) { m.preexisting = true; m.why = r.why; showInviteFailure(m, r); markClonePending(m); return r.why; } // önce neden, sonra "Beklemede" hâli (çerçeve/soluklaştırma temizlenir)
      if (r.uncertain) { m.uncertain = true; m.why = r.why; showInviteFailure(m, r); closePopups(); return r.why; }
      showInviteFailure(m, r.why || "buton tepki vermedi");
      closePopups();
      return r.why || "buton tepki vermedi";
    }
    await markDone(m);
    return LIMIT.test(popupText()) ? "LIMIT" : ""; // gitti ama LinkedIn limit uyarısı da verdiyse dur
  };
  // busy: bu kişi şu an gönderiliyor. Durdur + Başlat ile gelen yeni tur aynı kişiye ikinci kez tıklamasın.
  const tryOne = async (m, retry) => {
    m.busy = true;
    try { return await attempt(m, retry); } finally { m.busy = false; }
  };
  // Günlük/haftalık sınıra ulaşıldıysa durma durumunu döner
  const gate = async () => {
    await refresh();
    if (s.today >= s.cap) return { status: "idle", msg: "Günlük limite ulaşıldı 🎉" };
    if (s.week >= WEEK_CAP) return { status: "limit", msg: "Haftalık limite ulaşıldı" };
  };
  const stopLimit = () => done({ status: "limit", msg: "LinkedIn davet limitine ulaştı" });

  const failed = []; // [kişi, sebep]
  let streak = 0; // üst üste gitmeyen davet sayısı
  const tried = new Set();
  let seq = 0; // gönderim sırası numarası
  while (active()) { // 1. tur: hızlı, bulundukça gönder
    const next = marks.filter((m) => !m.sent && !m.busy && !m.uncertain && !m.preexisting && !tried.has(m)).sort((a, b) => b.n - a.n)[0];
    if (!next) {
      if (scanning) { await sleep(100); continue; } // tarama yeni kişi bulana kadar bekle
      break; // tarama bitti ve sıra boş
    }
    // gate + gönderim + sayaç kaydı sekmeler arası tek işlem: refresh kilit içinde taze okunur,
    // başka sekme gönderiyorsa (busy) kişi tried'a eklenmeden beklenir; kilit düşünce yeniden denetlenir.
    let stop = null;
    const r = await withInviteLock(async () => {
      stop = await gate();
      if (!active()) return "CANCELLED"; // gate beklerken Durdur: tıklama yok, durum zaten ayarlandı
      if (stop) return "STOP";
      tried.add(next);
      if (next.badge) next.badge.textContent = `#${++seq} · ${next.n} ortak`; // gönderim sırası kartta görünsün
      return tryOne(next, false);
    });
    if (r?.busy) { await sleep(250); continue; }
    if (!active()) return;
    if (stop) { scanning = false; return done(stop); }
    if (r === "CANCELLED") return; // Durdur: başarısız sayma, durumu ezme (gönderilmişse yukarıda onaylı sayıldı)
    if (r === "LIMIT") return stopLimit();
    if (r) {
      failed.push([next, r]);
      if (r !== "kart sayfada bulunamadı" && !next.preexisting && ++streak >= 10) { // LinkedIn yanıt vermiyor: ısrar etme, hesabı yorma
        return done({ status: "limit", msg: `Üst üste ${streak} davet gitmedi: ${r.slice(0, 60)}. Biraz bekleyip tekrar dene.` });
      }
    } else streak = 0;
    await sleep(rand(...GAP)); // sıradakine geç
  }
  if (!active()) return; // Durdur'a basıldı: durumu o taraf zaten ayarladı

  if (failed.length) { // 2. tur: sayfada gitmeyenleri (çoğu "not ekle" isteyenler) profil sekmesini KENDİSİ açıp gönderir
    for (const f of [...failed]) {
      if (!active()) break;
      if (f[0].uncertain || f[0].preexisting) continue; // sonucu belirsiz/önceden bekleyen davet profil sekmesiyle de yeniden denenmez
      // gate + profil gönderimi + sayaç tazeleme kilit içinde (profil sekmesi kilidi almaz; ana sekme tutar, bkz. core.js).
      // Başka sekme gönderiyorsa (busy) aynı kişiyle kilit düşünce yeniden denenir.
      let result;
      do {
        result = await withInviteLock(async () => {
          const stop = await gate();
          if (!active()) return { cancelled: true }; // gate beklerken Durdur: profil sekmesi açma
          if (stop) return { stop };
          done({ msg: `Profil sekmesinde gönderiliyor (${failed.length} kişi kaldı)` });
          const ok = await viaProfile(f[0], id);
          if (ok) {
            failed.splice(failed.indexOf(f), 1);
            f[0].sent = true;
            markClone(f[0]);
            await refresh();
            pop();
          }
          return { ok };
        });
        if (result?.busy) await sleep(250);
      } while (result?.busy && active());
      if (!active()) break;
      if (result?.cancelled) break;
      if (result?.stop) return done(result.stop);
      if (!result.ok) {
        if (f[0].uncertain || f[0].preexisting) { f[1] = f[0].why || f[1]; showInviteFailure(f[0], f[1]); }
        else { f[1] = "profil sekmesinde de gitmedi"; if (active()) showInviteFailure(f[0], f[1]); } // Durdur sonrası uydurma neden yazma
      }
      if (!active()) break; // iptal sonrası bekletme; onaylı gönderim yukarıda zaten sayıldı
      await sleep(rand(...GAP));
    }
    if (active()) box.scrollIntoView({ block: "start", behavior: "instant" });
  }
  if (failed.length) console.log("[Otomatik Bağlan] gitmeyen davetler:", failed.map(([m, why]) => m.clone.innerText.split("\n")[1] + " → " + why));
  if (location.pathname !== page) return; // sayfa takibi durumu güncelleyecek
  const sentAny = marks.some((m) => m.sent);
  const uncN = failed.filter(([m]) => m.uncertain).length;
  const msg = uncN ? `Davet sonucu doğrulanamadı (${uncN} kişi): sayaç artırılmadı, otomatik yeniden denenmedi. LinkedIn'de kontrol et.`
    : failed.length ? `${failed.length} davet gitmedi: ${failed[0][1].slice(0, 70)}`
    : sentAny ? "Bitti" : "Gönderilecek kişi yok";
  done({ status: "idle", msg });
}

