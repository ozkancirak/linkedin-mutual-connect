// Arka plan: sayfadaki betik zamanlayıcıyla sekme açamaz (tarayıcı açılır pencere engeli sayar), sekmeyi burası açar ve kapatır.
// Sadece eklentinin kendi betiğinden gelen mesajlara cevap verir.
const DAY = 864e5; // core.js ile aynı kayan 7 gün penceresi (SW klasik betik: paylaşılan modül yok)
// "sent" sayacı tek yazarla yazılır: iki sekme aynı anda okuyup yazarsa (read-modify-write) birbirini ezerdi.
// Kuyruk oku-yaz çiftini sıraya koyar; kuyruktaki iş bitmeden sıradaki okumaz. Hatalı iş kuyruğu kilitlemez.
let sentQ = Promise.resolve();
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
  if (msg?.type === "openProfile" && /^https:\/\/www\.linkedin\.com\//.test(msg.url || "")) {
    // Ön planda açılır: arka plan sekmelerinde zamanlayıcılar yavaşladığı için otomatik tıklama çok gecikirdi.
    // openerTabId sayesinde kapanınca odak yine ana sekmeye döner.
    chrome.tabs.create({ url: msg.url, active: true, openerTabId: sender.tab?.id }).then((tab) => reply({ tabId: tab.id }), () => reply(null));
    return true; // cevap asenkron
  }
  if (msg?.type === "closeTab") {
    const id = msg.tabId ?? sender.tab?.id;
    if (id != null) chrome.tabs.remove(id).catch(() => {});
    reply({});
  }
});
