const hasConnect = (el) => connectActions(el).some(isShown);
// Item adayı seçimi için "kanonik profil bağlantısı var mı" sinyali. Bu kimlik değildir: sahip yine
// sıkı profileUrl(item, btn) ile çözülür; birden çok farklı adres + genel etiket belirsiz kalır, kart atlanır.
const hasProfileLink = (el) => (el?.querySelectorAll ? [...el.querySelectorAll('a[href*="/in/"]')] : [])
  .some((a) => canonicalProfileUrl(a.href || a.getAttribute?.("href")));

// Kartı taşıyan öğe: tek Bağlan'lı atalar boyunca yukarı çıkılır (birden çok görünür Bağlan içeren atada durulur:
// o artık tek kişinin kartı değil satırın kendisidir). Satırda başka profil+Bağlan'lı kardeş varsa o ata kart öğesidir:
// 2'li satır ve carousel'de de çalışır (önceden en az 3 kardeş aranıyordu). Bulunamazsa profil bağlantısı içeren
// en yakın tek Bağlan'lı ata kullanılır. MAIN/BODY sınırında durulur.
function itemOf(el) {
  let withProfile;
  for (let e = el; e?.parentElement && e !== document.body && e.tagName !== "MAIN"; e = e.parentElement) {
    if (connectActions(e).filter(isShown).length > 1) break;
    const peers = [...(e.parentElement.children || [])].filter((peer) => peer !== e);
    if (hasProfileLink(e)) {
      withProfile ||= e;
      if (peers.some((peer) => hasConnect(peer) && hasProfileLink(peer))) return e;
    } else if (peers.filter(hasConnect).length >= 2) {
      return e;
    }
  }
  return withProfile || el;
}

// Sayfanın en üstündeki "Ortak bağlantısı olanlar" alanı. Kartların kopyaları burada durur,
// orijinaller yerinde kalır (LinkedIn'in sayfasına dokunmuyoruz, sadece yanına ekliyoruz).
let box, boxGrid;
function ensureBox(firstBtn) {
  if (box?.isConnected) return;
  const item = itemOf(firstBtn);
  let anchor = null; // ilk öneri bölümü: kardeşlerinden en az 2'sinde Bağlan butonu olan ata
  if (item !== firstBtn) {
    for (let e = item.parentElement; e && e.parentElement && e !== document.body; e = e.parentElement) {
      if ([...e.parentElement.children].filter(hasConnect).length >= 2) { anchor = e; break; }
    }
    anchor ||= item.parentElement.parentElement || item.parentElement; // tek bölüm varsa: bölümün kendisinin önüne
  }
  // Satır yapısını bulamazsak (kartlar beklenenden farklıysa) sayfanın ana alanının en başına koy,
  // asla bir kartın içine değil.
  anchor ||= document.querySelector("main")?.firstElementChild || document.body.firstElementChild;
  if (!box) {
  box = document.createElement("section");
  box.style.cssText = "background:#fff;border-radius:8px;box-shadow:0 0 0 1px rgba(0,0,0,.15);padding:16px 12px 12px;margin-bottom:8px;scroll-margin-top:90px";
  const h = document.createElement("h2");
  h.style.cssText = "margin:0 4px 12px;font:600 20px/1.3 -apple-system,system-ui,'Segoe UI',Roboto,sans-serif;color:rgba(0,0,0,.9)";
  boxGrid = document.createElement("div");
  boxGrid.style.cssText = "display:grid;grid-template-columns:repeat(auto-fill,minmax(180px,1fr));gap:8px;align-items:stretch";
  box.append(h, boxGrid);
  }
  anchor.parentElement.insertBefore(box, anchor);
}

// --- Test modu: uygun kartları mavi çerçeveler ve en üste taşır, hiçbir şey göndermez ---
// Önbellek: son 7 günde bulduğumuz kişiler {profilUrl: {n, t, sent, html}}.
// html = kartın kopyası. Sayfa yenilenince üstteki alan bununla, tarama yapmadan geri gelir.
// Davet gönderdiklerimizi bir daha önermeyiz.
let cache = {};
let saveT;
const saveCache = () => {
  clearTimeout(saveT);
  saveT = setTimeout(async () => {
    for (const k in cache) if (Date.now() - cache[k].t > 7 * DAY) delete cache[k];
    // Kart HTML'i yüzünden chrome.storage.local kotası (~10 MB) dolabilir: en eski %10'u atıp yeniden dene.
    // Kota dışı bir hata (ör. eklenti yeniden yüklendi) kayıt silmeyi gerektirmez: sadece yaz ve bırak.
    for (;;) {
      try { await chrome.storage.local.set({ people: cache }); break; } catch (e) {
        const old = Object.keys(cache).sort((a, b) => cache[a].t - cache[b].t);
        if (!/quota/i.test(e?.message) || !old.length) return console.error("[Otomatik Bağlan] kayıt başarısız", e);
        for (const k of old.slice(0, Math.ceil(old.length / 10))) delete cache[k];
      }
    }
    console.log("[Otomatik Bağlan] kaydedildi:", Object.keys(cache).length, "kişi");
  }, 500);
};
const normOwnerName = (x) => (x || "").replace(/\s+/g, " ").trim().toLocaleLowerCase("tr");
// Kart sahibi: karttaki TAM profil adresleri kanoniğe göre gruplanır (fotoğraf+ad aynı adresi tekrarlarsa tek kişi).
// Tek farklı adres varsa sahip odur. Birden çok farklı adres varsa (ör. ortak bağlantının bağlantısı önce geliyorsa)
// ilk bağlantı ASLA sahip sayılmaz: yalnız Bağlan düğmesinin etiketi tek bir kişinin adıyla eşleşirse o kişi seçilir;
// eşleşme yok/çoksa null döner, kart atlanır (kimliği belirsiz karta otomatik tıklama yok).
const profileUrl = (card, btn) => {
  if (!card?.querySelectorAll) return null;
  const byPath = new Map();
  for (const a of card.querySelectorAll('a[href*="/in/"]')) {
    const u = canonicalProfileUrl(a.href || a.getAttribute?.("href"));
    if (!u) continue;
    const e = byPath.get(u) || { url: u, names: new Set() };
    byPath.set(u, e);
    const t = normOwnerName(a.textContent || a.innerText || "");
    if (t) e.names.add(t);
  }
  if (byPath.size === 1) return [...byPath.values()][0].url;
  if (!byPath.size || !btn) return null;
  const label = normOwnerName((btn.getAttribute?.("aria-label") || "") + " " + (btn.innerText || btn.textContent || ""));
  if (!label) return null;
  const groups = [...byPath.values()];
  const full = groups.filter((g) => [...g.names].some((n) => n.length > 1 && label.includes(n)));
  if (full.length === 1) return full[0].url;
  if (full.length > 1) return null;
  const first = groups.filter((g) => [...g.names].some((n) => { const f = n.split(" ")[0]; return f.length > 1 && label.includes(f); }));
  return first.length === 1 ? first[0].url : null;
};
// Kişi anahtarı = TAM profil adresi (kanonik). Adres yoksa anahtar yok: ad metninden anahtar üretilmez,
// çünkü aynı/örtüşen isimli iki kişi aynı anahtara düşüp yanlış kişiye davet gidebilir.
const personKey = (item, btn) => profileUrl(item, btn);
const markSentUrl = (u) => {
  const want = profilePath(u);
  if (!want) return;
  let found = false;
  for (const k of Object.keys(cache)) if (profilePath(k) === want) { cache[k] = { ...cache[k], t: Date.now(), sent: true }; found = true; }
  if (!found) cache["https://www.linkedin.com" + want] = { n: 0, t: Date.now(), sent: true };
  saveCache();
};

const marks = []; // {card, item, clone, src, url, isNew}: üstteki alandaki her kişi
const byUrl = new Map(); // profil adresi -> kayıt (aynı kişiyi iki kez eklememek için)
const marked = new WeakSet();
let armed = false; // "Taramayı başlat"a basılınca açılır: ondan sonra gelen yeni kartlar da kendiliğinden taranır
const onGrow = () => location.pathname.startsWith("/mynetwork/");
const OUTLINE = ";outline:3px solid #0a66c2;outline-offset:2px;border-radius:10px";
const pageConnects = () => connectActions(document).filter((b) => isShown(b) && !box?.contains(b));
const firstConnect = () => pageConnects()[0];

// Sayfada bu kişinin gerçek Bağlan butonunu bul (yenileme sonrası geri gelen kopya için).
// Aday düğme bazında denetlenir: düğmenin kartından çözülen SAHİP adresi TAM hedefle aynı olmalı.
// Böylece ortak bağlantının bağlantısından yukarı tırmanıp sahibinin düğmesine ulaşmak (ya da tersi) imkânsızlaşır.
// Eşleşme YALNIZ TAM profil yolundan: ad benzerliği/alt dizge, konum ya da önek asla yeterli değil.
// Birden çok ayırt edici düğme (aynı adres iki kartta, bir kartta iki Bağlan) belirsizdir: hiçbiri tıklanmaz.
function ownerUrlOfBtn(b) {
  const c = cardOf(b);
  return c ? profileUrl(itemOf(c), b) : null;
}
function btnByUrl(url) {
  const want = profilePath(url);
  if (!want) return null;
  const hits = new Set();
  for (const b of connectActions(document)) {
    if (!b.isConnected || box?.contains(b) || !isShown(b)) continue;
    if (sameProfile(ownerUrlOfBtn(b), want)) hits.add(b);
  }
  return hits.size === 1 ? [...hits][0] : null;
}

// Saklı (tarama anındaki) düğme ancak hâlâ bağlıysa, hâlâ Bağlan ise ve kartından çözülen SAHİP
// hâlâ TAM bu kişinin adresiyse kullanılır; DOM yeniden çizildi/geri dönüştürüldü ya da SPA başka
// profile geçtiyse taze aramaya düşülür (orada da sahip kanıtı aynı sıkılıkla denetlenir).
function liveBtnFor(entry) {
  const b = entry?.src;
  if (b?.isConnected && isConnect(b) && profilePath(entry?.url)) {
    const c = cardOf(b);
    if (c && sameProfile(profileUrl(itemOf(c), b), entry.url)) return b;
  }
  return btnByUrl(entry?.url);
}

// Kopyadaki Bağlan düğmesi: gerçek kart bu sayfadaysa AYNI sekmede onun düğmesine basar ("Davetinize not eklensin mi?"
// çıkarsa "Not olmadan gönder"i de tıklar). Gerçek kart sayfada yoksa profili yeni sekmede açar, orada otomatik gönderilir.
function wire(entry) {
  const cb = connectActions(entry.clone)[0];
  cb?.addEventListener("click", async (e) => {
    e.preventDefault();
    e.stopImmediatePropagation();
    if (entry.busy || entry.sent || entry.uncertain || entry.preexisting) return; // çift tıklama / belirsiz ya da önceden bekleyen gönderimi tekrarlama
    entry.busy = true; // limit denetimi (refresh) beklerken ikinci tıklama da göndermesin
    clearInviteFailure(entry); // yeni deneme: önceki hata metni temizlenir (başarısızsa yenisi gösterilir)
    // refresh + limit denetimi + gönderim + recordSent sekmeler arası tek işlem (bkz. core.js withInviteLock):
    // başka sekme gönderiyorsa hiçbiri çalışmaz; kart + panelde "başka davet işleniyor" bildirilir.
    const result = await withInviteLock(async () => {
      await refresh(); // sayaçlar bayat olmasın: günlük/haftalık limit tazelenerek denetlenir
      const msg = limitMsg(typeof s !== "undefined" ? s : null);
      if (msg) { // limit dolu: Bağlan'a basılmaz, profil sekmesi açılmaz, sayaç artmaz; kart + panel bildirir, düğme yeniden denenebilir kalır
        entry.busy = false;
        entry.why = msg;
        cb.title = msg;
        cb.textContent = "Limit doldu";
        showInviteFailure(entry, msg);
        entry.clone.style.boxShadow = "0 0 0 3px #cc1016";
        if (typeof set === "function") set({ msg });
        return;
      }
      const b = liveBtnFor(entry);
      if (b) {
        const page = location.pathname;
        cb.textContent = "Gönderiliyor…";
        const r = await sendOne(b, 3000, () => location.pathname === page); // not penceresi çıkarsa notsuz gönderir; sayfadan ayrılınca tıklama durur
        entry.busy = false;
        if (r.ok) {
          entry.sent = true;
          markSentUrl(entry.url);
          await recordSent();
          await refresh();
          cb.textContent = "Gönderildi";
          cb.disabled = true;
        } else if (r.preexisting) {
          entry.preexisting = true;
          entry.why = r.why;
          showInviteFailure(entry, r); // önce neden, sonra "Beklemede" hâli (çerçeve/soluklaştırma temizlenir)
          markClonePending(entry); // sayılmaz/kaydedilmez: davet zaten önceden bekliyordu
        } else if (r.uncertain) {
          entry.uncertain = true;
          entry.why = r.why;
          cb.textContent = "Doğrulanamadı";
          cb.disabled = true;
          cb.title = r.why;
          entry.clone.style.boxShadow = "0 0 0 3px #cc1016";
          showInviteFailure(entry, r);
        } else {
          cb.textContent = "Tekrar dene"; // gitmedi: açık kalan pencereyi elle halledebilirsin
          entry.clone.style.boxShadow = "0 0 0 3px #cc1016";
          entry.why = r.why;
          showInviteFailure(entry, r); // iptal sonucunu helper eler: karta sahte hata yazılmaz
        }
      } else {
        const url = canonicalProfileUrl(entry.url); // adres TAM profil değilse hiçbir şey yapma (ad yedeği yok)
        if (!url) { entry.busy = false; return; }
        const pk = pendingKey(url); // yalnız bu profilin anahtarı: başka profilin bekleyen kaydı ezilmez
        await chrome.storage.local.set({ [pk]: { url, t: Date.now() } });
        window.open(url, "_blank");
        entry.busy = false;
        sweepPending(); // süresi dolmuş eski kayıtları fırsatçı temizle
      }
    });
    if (result?.busy) { // başka sekmede davet işleniyor: tıklama/gönderim olmadı, kart yeniden denenebilir kalır
      entry.busy = false;
      entry.why = INVITE_BUSY_MSG;
      cb.title = INVITE_BUSY_MSG;
      showInviteFailure(entry, INVITE_BUSY_MSG);
      entry.clone.style.boxShadow = "0 0 0 3px #cc1016";
      if (typeof set === "function") set({ msg: INVITE_BUSY_MSG });
    }
  }, true);
}

function addEntry(entry, n) {
  entry.n = n;
  entry.url = canonicalProfileUrl(entry.url); // kayıttaki eski/eksik biçimler kanoniğe iner; geçersizse null (tıklama yapmaz)
  if (!entry.url) return;
  // Kopyanın kendi Bağlan düğmesinden çözülen sahip, adresle aynı olmalı; çelişki/belirsizlik varsa
  // (ör. eski önbellekte ortak bağlantının adresiyle anahtarlanmış kart) kayıt hiç oluşturulmaz:
  // ne aynı sekmede tıklama ne de profil sekmesi yedeği yanlış kişiyi hedefleyebilir.
  const cb0 = connectActions(entry.clone)[0];
  if (cb0 && !sameProfile(profileUrl(entry.clone, cb0), entry.url)) return;
  // Kopyayı KENDİ kutumuza sarıyoruz: rozet, çerçeve ve soluklaştırma LinkedIn'in elemanına değil bizim kutuya bağlı olsun.
  // (LinkedIn elemanı "display:contents" gibi kutusuz olursa rozet sayfanın başka yerine yapışıyordu.)
  const inner = entry.clone;
  inner.style.cssText += ";flex:1 1 auto;min-width:0;max-width:none;margin:0";
  const wrap = document.createElement("div");
  wrap.style.cssText = "position:relative;display:flex;min-width:0;border-radius:8px";
  wrap.style.order = -n; // ortağı çok olan önce
  // Köşede ortak sayısı rozeti: sıralamayı gözle görebilesin
  const badge = document.createElement("span");
  badge.textContent = n + " ortak";
  badge.style.cssText = "position:absolute;top:8px;left:8px;z-index:3;background:#0a66c2;color:#fff;border-radius:10px;padding:1px 8px;font:600 11px/18px -apple-system,system-ui,sans-serif;pointer-events:none";
  entry.badge = badge;
  wrap.append(inner, badge);
  entry.clone = wrap;
  wire(entry);
  boxGrid.append(wrap);
  marks.push(entry);
  if (entry.url) byUrl.set(entry.url, entry);
}

function refreshBox() {
  if (!box) return;
  const sorted = [...marks].sort((a, b) => b.n - a.n).map((m) => m.clone); // ortağı çok olan başta
  if (sorted.some((c, i) => boxGrid.children[i] !== c)) boxGrid.append(...sorted);
  const fresh = marks.filter((m) => m.isNew).length; // önbellekte olmayan, yani ilk kez gördüğümüz
  box.firstChild.textContent = `Ortak bağlantısı olanlar (${marks.length}${fresh && fresh < marks.length ? ` · ${fresh} yeni` : ""})`;
  box.style.display = marks.length ? "" : "none";
}

// Kaydettiğimiz kart HTML'ini güvenli şekilde elemana çevir (script ve on* olayları ayıklanır)
function htmlToEl(html) {
  const d = new DOMParser().parseFromString(html, "text/html");
  d.querySelectorAll("script,iframe,object,embed").forEach((n) => n.remove());
  d.body.querySelectorAll("*").forEach((n) => [...n.attributes].forEach((a) => /^on/i.test(a.name) && n.removeAttribute(a.name)));
  const el = d.body.firstElementChild;
  return el && document.importNode(el, true);
}

// Önbellekteki kişileri tarama yapmadan üstteki alana geri koyar
function restore() {
  const f = firstConnect();
  if (!f) return;
  for (const [rawUrl, p] of Object.entries(cache)) {
    const url = canonicalProfileUrl(rawUrl); // eski metin anahtarları (t:Ad|Başlık) ve profil olmayanlar geri yüklenmez
    if (!url || !p.html || p.sent || p.n < s.min || byUrl.has(url) || Date.now() - p.t > 7 * DAY) continue;
    try { ensureBox(f); } catch (e) { console.error("[Otomatik Bağlan] üst alan oluşturulamadı", e); return; }
    const clone = htmlToEl(p.html);
    if (clone) addEntry({ card: null, item: null, clone, src: null, url, isNew: false }, p.n);
  }
  refreshBox();
  set({ found: marks.length });
  console.log("[Otomatik Bağlan] geri yüklendi:", marks.length, "kişi (kayıtlı:", Object.keys(cache).length + ")");
}
let restoring = false;
async function restoreWhenReady() {
  if (restoring) return;
  restoring = true;
  for (let i = 0; i < 40 && !firstConnect(); i++) await sleep(500); // ilk kartlar gelsin (en fazla ~20 sn)
  if (onGrow()) restore();
  restoring = false;
}

// Sayfadaki yeni kartlara bir kez bakar. Elle ya da otomatik kaydırma fark etmez.
function scanOnce() {
  let seen = 0, added = 0, first;
  for (const b of pageConnects()) {
    seen++;
    first ||= b;
    const c = cardOf(b);
    if (!c || marked.has(c)) continue;
    const n = mutualCount(c.innerText);
    if (n < s.min) continue;
    // Profil bağlantısı (ad, fotoğraf) kartın üst kısmında, c'nin (ortak yazısı + buton) dışında kalıyor.
    // O yüzden adresi bütün karttan ara; yoksa kişi hiç kaydedilmez ve yenileyince kaybolur.
    const item = itemOf(c);
    const url = personKey(item, b), old = url && cache[url];
    marked.add(c);
    if (!url) continue; // adresi TAM çıkarılamayan kart üst alana eklenmez: kimliği belirsiz kişiye otomatik tıklama yok
    if (old?.sent) continue; // daha önce davet gönderdiğimiz kişiyi tekrar önerme
    const prev = byUrl.get(url);
    if (prev) { // yenileme sonrası geri yüklediğimiz kişi: kopyası zaten var, gerçek karta bağla
      Object.assign(prev, { card: c, item, src: b });
      item.style.cssText += OUTLINE;
      continue;
    }
    added++;
    try { ensureBox(first); } catch (e) {
      console.error("[Otomatik Bağlan] üst alan oluşturulamadı", e);
      set({ msg: "Üst alan oluşturulamadı (konsola bak)" });
      continue;
    }
    const clone = item.cloneNode(true); // önce kopyala (çerçevesiz kalsın), sonra orijinali işaretle
    item.style.cssText += OUTLINE; // kartın tamamı
    if (url) { cache[url] = { n, t: Date.now(), sent: false, html: clone.outerHTML }; saveCache(); }
    addEntry({ card: c, item, clone, src: b, url, isNew: !old }, n);
  }
  refreshBox();
  if (seen !== s.seen || added) set({ found: marks.length, seen });
  return added;
}

// Min. ortak değişince eski işaretleri sil, baştan bak
function resetMarks() {
  for (const m of marks) {
    if (m.item) m.item.style.outline = "";
    m.clone.remove();
    if (m.card) marked.delete(m.card);
  }
  marks.length = 0;
  byUrl.clear();
  if (box) box.style.display = "none";
}

// Sayfa değişince (yeni kart yüklenince) kendiliğinden tara. Gönderme moduna dokunmaz.
let t;
new MutationObserver(() => {
  clearTimeout(t);
  t = setTimeout(() => { if (armed && s.dry && onGrow()) scanOnce(); }, 600);
}).observe(document.body, { childList: true, subtree: true });

// Kaydırdıktan sonra yeni buton ya da yeni yükseklik gelene kadar bekler (en fazla ms). Geldiyse hemen true döner.
async function waitGrow(n0, h0, ms, active) {
  const count = () => pageConnects().length;
  for (const t0 = Date.now(); Date.now() - t0 < ms && active(); ) {
    await sleep(50);
    if (!active()) break;
    if (count() > n0 || document.documentElement.scrollHeight > h0) { await sleep(80); return true; } // gelenler otursun
  }
  return false;
}

let scanned = false; // sayfa sonuna kadar tarandı mı? Tarandıysa "Bul ve gönder" tekrar taramaz

// Kendisi aşağı kaydırıp tüm kartları yükler, sonra uygunlara gider.
// keep=true: bitince durumu "running" bırakır (arkasından gönderme sürecek). Doğal bittiyse true döner.
// id: bu turun numarası. Gönderme döngüsü kendi numarasını verir, tek başına başlatılınca yenisi alınır.
async function scan(keep, id = ++runId) {
  const page = location.pathname;
  const active = () => alive(id) && onGrow() && location.pathname === page;
  armed = true;
  set({ status: "running", msg: "" });
  // Durma ölçütü "yeni uygun kişi çıkmadı" DEĞİL, "sayfa artık uzamıyor ve yeni buton gelmiyor":
  // çoğu kartta ortak bağlantı yok, o yüzden eşleşme sayısına bakmak erken bırakıyordu.
  let idle = 0, crashed = false;
  try {
    for (let step = 0; active() && idle < 3 && step < 150; step++) { // 150 tur: ne olur ne olmaz üst sınır
      scanOnce();
      const btns = pageConnects();
      const n0 = btns.length, h0 = document.documentElement.scrollHeight;
      // Listenin son kartını ekranın üstüne getir: LinkedIn'de sayfayı çoğu zaman window değil içteki bir kutu
      // kaydırıyor. scrollIntoView hangi kutu kayıyorsa onu kaydırır ve altındaki "daha fazla yükle"yi tetikler.
      const last = btns.at(-1), top0 = last?.getBoundingClientRect().top;
      last?.scrollIntoView({ block: "start", behavior: "instant" });
      // Son kart yerinden oynamadıysa zaten sayfanın dibindeyiz: uzun bekleme, kısa kontrol yap
      const moved = last ? Math.abs(last.getBoundingClientRect().top - top0) > 2 : true;
      const grew = await waitGrow(n0, h0, moved ? 3000 : 1200, active); // yeni kartlar gelir gelmez devam et, sabit bekleme yok
      if (!active()) break; // beklerken Durdur: bayat tarama kayda/duruma dokunmasın
      scanOnce();
      idle = grew ? 0 : idle + 1; // 3 kez (yaklaşık 9 sn) üst üste yeni bir şey gelmezse bitti
    }
  } catch (e) { // beklenmedik hata (LinkedIn işaretlemesi değişti vb.): tarama biter, durum "running"de takılı kalmaz
    crashed = true;
    console.error("[Otomatik Bağlan] tarama hatası", e);
  }
  const completed = !crashed && active(); // Durdur'a basılmadan ve hata vermeden doğal olarak bitti
  if (completed) scanned = true;
  console.table(marks.map((m) => ({ ad: m.clone.innerText.split("\n")[0], ortak: m.n })));
  if (keep) return completed;
  if (id !== runId) return; // Durdur'a basıldı (ya da yeni tur başladı): durumu o taraf zaten ayarladı, ezme
  if (location.pathname !== page) return; // sayfa takibi durumu güncelleyecek
  if (marks.length) box.scrollIntoView({ behavior: "smooth", block: "start" }); // üstteki alana kendisi kaydırır
  set({
    status: "idle",
    msg: crashed ? "Tarama hata verdi (konsola bak)" : s.seen ? "" : "'Bağlan' butonu bulunamadı — seçici uyuşmuyor",
  });
}

