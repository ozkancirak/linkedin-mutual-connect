// Arka plan: sayfadaki betik zamanlayıcıyla sekme açamaz (tarayıcı açılır pencere engeli sayar), sekmeyi burası açar ve kapatır.
// Sadece eklentinin kendi betiğinden gelen mesajlara cevap verir.
const DAY = 864e5; // core.js ile aynı kayan 7 gün penceresi (SW klasik betik: paylaşılan modül yok)
// "sent" sayacı tek yazarla yazılır: iki sekme aynı anda okuyup yazarsa (read-modify-write) birbirini ezerdi.
// Kuyruk oku-yaz çiftini sıraya koyar; kuyruktaki iş bitmeden sıradaki okumaz. Hatalı iş kuyruğu kilitlemez.
let sentQ = Promise.resolve();
// openProfile ile açılan profil sekmelerinin sahipliği: tabId -> openerTabId. Yalnız bunlar kapatılabilir.
// ponytail: kayıt yalnız bellek içi; SW yeniden başlarsa uçar ama akış saniyeler sürer, kalıcılaştırmak gerekirse storage'a taşınır.
const openedTabs = new Map();
chrome.tabs.onRemoved?.addListener((tabId) => openedTabs.delete(tabId));
const parseLinkedIn = (u) => {
  if (typeof u !== "string" || !u) return null;
  let url;
  try { url = new URL(u); } catch { return null; }
  return url.protocol === "https:" && !url.username && !url.password && !url.port && (url.hostname === "www.linkedin.com" || url.hostname === "linkedin.com") ? url : null;
};
const isMynetwork = (u) => { const url = parseLinkedIn(u); return !!url && (url.pathname === "/mynetwork" || url.pathname.startsWith("/mynetwork/")); };
const isProfileUrl = (u) => {
  const m = parseLinkedIn(u)?.pathname.match(/^\/in\/([^/]+)\/?$/i);
  if (!m) return false;
  try { const slug = decodeURIComponent(m[1]); return !!slug && slug !== "." && slug !== ".." && !/[\s/\\]/.test(slug); } catch { return false; }
};
chrome.runtime.onMessage.addListener((msg, sender, reply) => {
  if (msg?.type === "recordSent") {
    const task = sentQ.then(async () => {
      const { sent = [] } = await chrome.storage.local.get("sent");
      const now = Date.now();
      await chrome.storage.local.set({ sent: [...sent.filter((t) => now - t < 7 * DAY), now] });
    });
    sentQ = task.catch(() => {});
    task.then(() => reply({ ok: true }), (e) => reply({ ok: false, error: String(e?.message || e) }));
    return true; // cevap asenkron
  }
  if (msg?.type === "openProfile") {
    // Yalnız ana frame'den (/mynetwork/ ana sekmesi) profil açılabilir; yabancı/alt-frame istek reddedilir.
    if ((sender.frameId ?? 0) !== 0 || !sender.tab?.id || sender.id !== chrome.runtime.id || !isMynetwork(sender.tab?.url ?? sender.url) || !isProfileUrl(msg.url)) return reply(null);
    // Ön planda açılır: arka plan sekmelerinde zamanlayıcılar yavaşladığı için otomatik tıklama çok gecikirdi.
    // openerTabId sayesinde kapanınca odak yine ana sekmeye döner.
    chrome.tabs.create({ url: msg.url, active: true, openerTabId: sender.tab.id }).then((tab) => {
      if (tab?.id != null) openedTabs.set(tab.id, sender.tab.id);
      reply({ tabId: tab.id });
    }, () => reply(null));
    return true; // cevap asenkron
  }
  if (msg?.type === "closeTab") {
    // Yalnız openProfile ile açılan (tabId -> opener) ve gönderenin sahibi olduğu sekme kapatılabilir;
    // profil sekmesinin kendisi de kendi tabId'sini kapatabilir. Rastgele tabId istekleri reddedilir.
    const id = msg.tabId ?? sender.tab?.id;
    if (id != null && (openedTabs.get(id) === sender.tab?.id || (id === sender.tab?.id && openedTabs.has(id)))) {
      chrome.tabs.remove(id).catch(() => {});
      openedTabs.delete(id);
    }
    reply({});
  }
});
