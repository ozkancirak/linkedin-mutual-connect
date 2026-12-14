// --- Gönderim hızı: seri, mola yok. Sadece iki davet arası kısa rastgele bekleme (ms) ---
const GAP = [450, 1000];
// Gönder düğmesi etiketleri: yalnız bu TAM ifadeler sayılır ("... gönder ..." içeren yazı sayılmaz)
const SEND_LABEL = /^(?:not olmadan gönder|not eklemeden gönder|send without a note|send|gönder)$/i;
// Davet penceresinin TAM başlıkları (TR/EN). Genel "not ekle"/"add a note" yeterli değil.
const INVITE_TITLE = /^(?:davetinize not eklensin mi|add a note to your invitation)\??$/i;
const normText = (s) => (s || "").trim().replace(/\s+/g, " ");

// Görünürlük: gerçek tarayıcı API'leri (getComputedStyle + getClientRects); sahte DOM'a düşme yok
const isVisible = (el) => {
  if (!el) return false;
  const cs = getComputedStyle(el);
  return cs.display !== "none" && cs.visibility !== "hidden" && el.getClientRects().length > 0;
};
const isEnabled = (el) => !!el && !el.disabled && el.getAttribute?.("disabled") == null && el.getAttribute?.("aria-disabled") !== "true";
const btnLabels = (x) => [(x.getAttribute?.("aria-label") || ""), (x.innerText || ""), (x.textContent || "")].map(normText).filter(Boolean);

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


// Bağlan'a basar ve davetin gittiğini doğrular: butonun etiketi ya da yazısı değişir ("Beklemede" vb.) ya da
// "not ekle" penceresi çıkar (onu notsuz gönderir). Sabit bekleme yok. Gitmediyse {ok:false, why: sebep}.
async function sendOne(b, wait = 2000) {
  const snap = () => (b.getAttribute("aria-label") || "") + "|" + (b.innerText || "").trim();
  const before = snap();
  // Buton DOM'dan koptuysa LinkedIn listeyi yeniden çizmiş olabilir: aynı kişinin Bağlan butonu hâlâ sayfadaysa davet gitmemiştir
  const who = b.getAttribute("aria-label");
  const stillConnect = () => !!who && [...document.querySelectorAll("button")].some((x) => x.getAttribute("aria-label") === who && isConnect(x));
  b.click();
  for (let i = 0; i < wait / 40; i++) {
    await sleep(40);
    const send = noteSendBtn();
    if (send) { send.click(); await sleep(120); return { ok: true }; }
    if (b.isConnected ? snap() !== before : !stillConnect()) return { ok: true }; // buton tepki verdi
  }
  return { ok: false, why: popupText() };
}

// Kopyadaki kişiyi "Gönderildi" göster: çerçeveyi kaldır, soluklaştır, düğmeyi kilitle
function markClone(m) {
  m.clone.style.boxShadow = "";
  m.clone.style.opacity = ".55";
  const cb = [...m.clone.querySelectorAll("button")].find((x) => isConnect(x));
  if (cb) { cb.textContent = "Gönderildi"; cb.disabled = true; }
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
// yapar ve sonucu "connectResult" olarak yazar. Burada o sonuç beklenir, bitince sekme kapatılır.
async function viaProfile(m, id) {
  const url = canonicalProfileUrl(m.url); // TAM profil adresi değilse sekme açılmaz (ad/konum yedeği yok)
  if (!url) return false;
  // Kayıt kartının (kopyanın) Bağlan düğmesinden çözülen sahip bu adresle aynı olmalı; çelişki/belirsizlikte
  // profil sekmesi hiç açılmaz: ortak bağlantının adresi yanlışlıkla anahtarlanmışsa bile ona davet gitmez.
  const cb = m.clone?.querySelectorAll ? [...m.clone.querySelectorAll("button")].find((x) => isConnect(x)) : null;
  if (cb && !sameProfile(profileUrl(m.clone, cb), url)) return false;
  const t0 = Date.now();
  await chrome.storage.local.set({ pendingConnect: { url, t: t0, auto: true } });
  const res = await chrome.runtime.sendMessage({ type: "openProfile", url }).catch(() => null);
  if (!res) { console.warn("[Otomatik Bağlan] sekme açılamadı: eklentiyi chrome://extensions sayfasında yeniden yükle"); return false; }
  let ok = false;
  for (let i = 0; i < 160 && alive(id); i++) { // en çok ~40 sn
    await sleep(250);
    const { connectResult: r } = await chrome.storage.local.get("connectResult");
    if (r && sameProfile(r.url, url) && r.t >= t0) { ok = r.ok; break; }
  }
  chrome.runtime.sendMessage({ type: "closeTab", tabId: res.tabId }).catch(() => {});
  return ok;
}

// --- Ana döngü: "Bul ve gönder" ---
// Daha önce sayfa sonuna kadar tarandıysa taramaz, bulunanlara direkt gönderir.
// Taranmadıysa taramayla gönderim AYNI ANDA yürür: bir kişi bulunur bulunmaz sıradaki davet gider,
// taramanın bitmesi beklenmez. Gönderen hep o an bulunanlar arasında ortağı en çok olanı seçer.
async function run() {
  const id = ++runId;
  // Durumu sadece bu tur hâlâ güncelse yaz: Durdur'a basılmış eski tur, yeni turun durumunu ezmesin
  const done = (o) => id === runId && set(o);
  set({ status: "running", msg: "" });
  let scanning = !scanned; // tarama hâlâ sürüyor mu
  if (scanning) scan(true, id).finally(() => { scanning = false; }); // hata verse de bayrak düşer, yoksa döngü sonsuza dek bekler
  else {
    if (!marks.some((m) => !m.sent)) return done({ status: "idle", msg: "Gönderilecek kişi yok" });
    box.scrollIntoView({ block: "start", behavior: "instant" }); // gönderimi üstteki alandan izle
  }

  // Bir kişiyi dener. "" = gitti, "LIMIT" = LinkedIn limit uyarısı verdi, başka yazı = gitmedi (sebep)
  const attempt = async (m, retry) => {
    const b = liveBtnFor(m); // saklı düğme ancak kartı hâlâ TAM bu kişiyi gösteriyorsa; yoksa TAM adresle taze arama
    if (!b) return "kart sayfada bulunamadı"; // kayıttan geri gelmiş/ adresi belirsiz, bu sayfada güvenle tıklanamaz
    if (!scanning) m.clone.scrollIntoView({ block: "nearest", behavior: "smooth" }); // tarama sürerken sayfayı oynatma
    m.clone.style.boxShadow = "0 0 0 3px #057642"; // şu an gönderilen
    if (retry) b.scrollIntoView({ block: "center", behavior: "instant" }); // 2. tur: kartı görünür yapıp yavaşça dene
    const r = await sendOne(b, retry ? 3500 : 2000);
    if (!r.ok) {
      m.clone.style.boxShadow = "0 0 0 3px #cc1016"; // kırmızı: gitmedi
      console.warn("[Otomatik Bağlan] gitmedi:", { kişi: m.url, sebep: r.why || "buton tepki vermedi", buton: b.outerHTML.slice(0, 220), gizli: !isVisible(b), pasif: !!(b.disabled || b.getAttribute("aria-disabled")), denemeTuru: retry ? 2 : 1, pencere: dialogInfo() });
      if (LIMIT.test(r.why)) return "LIMIT";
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
  while (alive(id)) { // 1. tur: hızlı, bulundukça gönder
    const next = marks.filter((m) => !m.sent && !m.busy && !tried.has(m)).sort((a, b) => b.n - a.n)[0];
    if (!next) {
      if (scanning) { await sleep(100); continue; } // tarama yeni kişi bulana kadar bekle
      break; // tarama bitti ve sıra boş
    }
    const stop = await gate();
    if (stop) { scanning = false; return done(stop); }
    tried.add(next);
    if (next.badge) next.badge.textContent = `#${++seq} · ${next.n} ortak`; // gönderim sırası kartta görünsün
    const r = await tryOne(next, false);
    if (r === "LIMIT") return stopLimit();
    if (r) {
      failed.push([next, r]);
      if (r !== "kart sayfada bulunamadı" && ++streak >= 10) { // LinkedIn yanıt vermiyor: ısrar etme, hesabı yorma
        return done({ status: "limit", msg: `Üst üste ${streak} davet gitmedi: ${r.slice(0, 60)}. Biraz bekleyip tekrar dene.` });
      }
    } else streak = 0;
    await sleep(rand(...GAP)); // sıradakine geç
  }
  if (!alive(id)) return; // Durdur'a basıldı: durumu o taraf zaten ayarladı

  if (failed.length) { // 2. tur: sayfada gitmeyenleri (çoğu "not ekle" isteyenler) profil sekmesini KENDİSİ açıp gönderir
    for (const f of [...failed]) {
      if (!alive(id)) break;
      const stop = await gate();
      if (stop) return done(stop);
      done({ msg: `Profil sekmesinde gönderiliyor (${failed.length} kişi kaldı)` });
      const ok = await viaProfile(f[0], id);
      if (ok) {
        failed.splice(failed.indexOf(f), 1);
        f[0].sent = true;
        markClone(f[0]);
        await refresh();
        pop();
      } else f[1] = "profil sekmesinde de gitmedi";
      await sleep(rand(...GAP));
    }
    if (alive(id)) box.scrollIntoView({ block: "start", behavior: "instant" });
  }
  if (failed.length) console.log("[Otomatik Bağlan] gitmeyen davetler:", failed.map(([m, why]) => m.clone.innerText.split("\n")[1] + " → " + why));
  const sentAny = marks.some((m) => m.sent);
  const msg = failed.length ? `${failed.length} davet gitmedi: ${failed[0][1].slice(0, 70)}`
    : sentAny ? "Bitti" : "Gönderilecek kişi yok";
  done({ status: "idle", msg });
}

