// Çalışır: linkedin.com/mynetwork/* ("Tanıyor olabileceğiniz kişiler")
// Bağlan aksiyonu: yalnız <button> değil, öneri kartlarındaki [role="button"] ve custom-invite bağlantıları da.
const CARD_ACTIONS = 'button,[role="button"],a[href*="/custom-invite"]';
// Bağlan etiketi: İngilizce ("Connect", "Connect with X", "Invite X to connect") ve Türkçe
// ("Bağlan", "Bağlantı kur", "X ile bağlantı kur", "...bağlantı kurmaya davet et"). Çıpalı: alt dizge yetmez.
const CONNECT = /^(?:connect(?: with .+)?|invite .+ to connect|bağlan|(?:.+ ile )?bağlantı kur(?:\s*[:\-]\s*.+|\s+.+)?|(?:.+ )?bağlantı kurmaya davet et)$/iu;
const MUTUAL_N = /(\d+)\s+(other\s+|diğer\s+)?(mutual|ortak)/i;
const MUTUAL_ANY = /mutual connection|ortak bağlantı/i;
const LIMIT = /invitation limit|weekly invitation|davet (sınırı|limiti)|haftalık davet/i;
const WEEK_CAP = 100; // LinkedIn'in yaklaşık haftalık tavanı (kayan 7 gün)
const DAY = 864e5;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const rand = (a, b) => a + Math.random() * (b - a);
// Hem aria-label hem görünen yazı denenir: dile göre biri farklı olabilir (ör. Türkçede etiket başka, yazı "Bağlantı kur").
// Çok satırlı etiketler tek satıra iner; innerText yoksa textContent yedeğe bakılır. getClientRects yoksa öğe görünür sayılır
// (sahte DOM/test ortamıyla uyum; gerçek DOM'da gizli öğe boş dikdörtgen listesi verir). Ad `isShown`: send.js'in `isVisible`'ı ile çakışmaz.
const cleanText = (text) => String(text ?? "").trim().replace(/\s+/g, " ");
const actionLabels = (el) => [el?.getAttribute?.("aria-label"), el?.innerText || el?.textContent].map(cleanText);
const isConnect = (el) => actionLabels(el).some((label) => CONNECT.test(label));
const isShown = (el) => !!el && (typeof el.getClientRects !== "function" || el.getClientRects().length > 0);
const connectActions = (el) => (el?.querySelectorAll ? [...el.querySelectorAll(CARD_ACTIONS)].filter(isConnect) : []);
const mutualCount = (text) => {
  const m = text.match(MUTUAL_N);
  if (m) return +m[1] + (m[2] ? 1 : 0); // "Eda and 5 other mutual connections" => 6
  return MUTUAL_ANY.test(text) ? 1 : 0; // "Eda is a mutual connection" => 1
};

// Kişi kimliği = normalize edilmiş TAM LinkedIn profil yolu (/in/<kısa-ad>); ad asla kimlik sayılmaz.
// Sorgu/parça/sondaki eğik çizgi yok sayılır; profil olmayan adres, yabancı konak ve /in/<kısa-ad> dışı yol reddedilir.
const profilePath = (u) => {
  if (typeof u !== "string" || !u) return null;
  let url;
  try { url = new URL(u, "https://www.linkedin.com/"); } catch { return null; }
  if (!/(^|\.)linkedin\.com$/i.test(url.hostname)) return null;
  const m = url.pathname.match(/^\/in\/([^/]+)\/?$/i);
  if (!m) return null;
  let slug;
  try { slug = decodeURIComponent(m[1]); } catch { return null; }
  return !slug || /[\s/]/.test(slug) ? null : "/in/" + slug.toLowerCase();
};
const canonicalProfileUrl = (u) => { const p = profilePath(u); return p ? "https://www.linkedin.com" + p : null; };
const sameProfile = (a, b) => { const x = profilePath(a); return !!x && x === profilePath(b); };

// Bekleyen profil işi/sonucu profil yoluna bağlı anahtarda tutulur: her sekme yalnız kendi profilinin
// kaydını yazar/okur/siler; başka profilin (ya da elle açılan sekmenin) kaydı ezilmez, yanlış sekmede tüketilmez.
const PENDING_TTL = 90000;
const pendingKey = (u) => { const p = profilePath(u); return p ? "pendingConnect:" + p : null; };
const resultKey = (u) => { const p = profilePath(u); return p ? "connectResult:" + p : null; };
const isPendingKey = (k) => /^(pendingConnect|connectResult):/.test(k);
// Süresi dolmuş bekleyen iş/sonuç kayıtlarını temizle; taze kayıtlara ve anahtar dışı veriye dokunma.
// Kaldırma öncesi aynı t ile hâlâ eskiyse silinir: arada tazelenen kayıt (aynı profil yeniden yazıldıysa) silinmez.
async function sweepPending() {
  try {
    const now = Date.now();
    let vals;
    if (chrome.storage.local.getKeys) {
      const ks = (await chrome.storage.local.getKeys()).filter(isPendingKey);
      if (!ks.length) return;
      vals = await chrome.storage.local.get(ks);
    } else {
      vals = Object.fromEntries(Object.entries((await chrome.storage.local.get(null)) || {}).filter(([k]) => isPendingKey(k)));
      if (!Object.keys(vals).length) return;
    }
    const dead = Object.entries(vals).filter(([, v]) => !v || now - v.t > PENDING_TTL);
    if (!dead.length) return;
    const cur = await chrome.storage.local.get(dead.map(([k]) => k));
    const kill = dead.filter(([k, v]) => { const c = cur[k]; return !c || (c.t === v?.t && now - c.t > PENDING_TTL); }).map(([k]) => k);
    if (kill.length) await chrome.storage.local.remove(kill);
  } catch { /* temizlik kritik değil */ }
}

// Bağlan aksiyonundan yukarı çık: tek görünür Bağlan'lı ve "ortak" metni içeren ilk ata = kart.
// Tırmanış MAIN'de (ve BODY'de) durur: sayfanın bütününü kart sayma.
function cardOf(btn) {
  for (let el = btn?.parentElement; el && el.tagName !== "MAIN" && (typeof document === "undefined" || el !== document.body); el = el.parentElement) {
    if (connectActions(el).filter(isShown).length > 1) return null;
    if (mutualCount(el.innerText || "")) return el;
  }
  return null;
}

// --- Sayaçlar: gönderim zamanları kayan 7 günde tutulur ---
async function counts() {
  const { sent = [] } = await chrome.storage.local.get("sent");
  const now = Date.now(), mid = new Date().setHours(0, 0, 0, 0);
  const wk = sent.filter((t) => now - t < 7 * DAY);
  return { wk, today: wk.filter((t) => t >= mid).length };
}
// Gönderilen daveti sayaca ekler (7 günden eskiler atılır).
// Yazmayı arka plan kuyruğu yapar (tek yazar): iki sekme aynı anda yazarsa read-modify-write yarışı birbirini ezerdi.
// Arka plan yok/eskiyse (ör. testlerin sahte chrome'u) doğrudan yazmaya düşülür; eski davranış korunur.
async function recordSent() {
  try {
    const r = await chrome.runtime?.sendMessage?.({ type: "recordSent" });
    if (r?.ok) return;
  } catch { /* arka plana ulaşılamadı: aşağıdaki doğrudan yazma */ }
  const { sent = [] } = await chrome.storage.local.get("sent");
  await chrome.storage.local.set({ sent: [...sent.filter((t) => Date.now() - t < 7 * DAY), Date.now()] });
}
// Sayaç durumu (s.today/s.cap/s.week) günlük ya da haftalık tavana ulaşmışsa engel mesajı; ulaşmadıysa null.
// Öncelik otomatik turdaki gate ile aynı: önce günlük, sonra haftalık.
const limitMsg = (st) => (!st ? null : st.today >= st.cap ? "Günlük limite ulaşıldı" : st.week >= WEEK_CAP ? "Haftalık limite ulaşıldı" : null);

// Sekmeler arası davet kilidi: iki sekmede aynı anda "limit-1" okunup limit aşılamasın diye
// refresh + limit denetimi + gönderim + recordSent tek işlem olarak yürür (bkz. send.js run, people.js wire).
// ifAvailable: başka sekme meşgulse beklemez, {busy:true} döner. navigator.locks yoksa doğrudan çalışılır
// (eski davranış; kilit yokken yarış penceresi kalır). Profil sekmesi (profile.js) bu kilidi almaz:
// ana sekme viaProfile boyunca kilidi tutar, profil sekmesindeki gönderim/sayaç ona bağlı ilerler.
const INVITE_LOCK = "linkedin-mutual-connect:invite";
const INVITE_BUSY_MSG = "Başka bir davet işleniyor";
async function withInviteLock(fn) {
  const locks = typeof navigator !== "undefined" ? navigator.locks : null;
  if (!locks?.request) return fn();
  return locks.request(INVITE_LOCK, { ifAvailable: true }, async (lock) => (lock ? fn() : { ok: false, busy: true, why: INVITE_BUSY_MSG }));
}

