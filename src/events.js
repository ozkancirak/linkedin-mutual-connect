// --- Olaylar ---
let dragged = false;
function stopRun() {
  runId++; // çalışan döngüler bir sonraki adımda kendiliğinden çıkar, durumu bir daha ezmez
  if (profileToken) chrome.storage.local.set({ cancelledRun: profileToken }); // açık otomatik profil işi de tıklamadan önce iptali görsün (elle açılan işte run yok, etkilenmez)
  closeProfileTab?.();
  set({ status: "idle", msg: "Durduruldu" });
}
root.addEventListener("click", (e) => {
  const t = e.target.closest("button");
  if (!t) return;
  if (t.id === "pill") return dragged ? (dragged = false) : set({ open: !s.open });
  if (t.id === "go") {
    if (s.status !== "running") return s.dry ? scan() : run();
    return stopRun();
  }
  if (t.dataset.mode) {
    if (s.status === "running") return; // çalışırken mod değişmesin
    s.dry = t.dataset.mode === "scan";
    chrome.storage.local.set({ dry: s.dry });
    return render();
  }
  if (t.dataset.k) setNum(t.dataset.k, s[t.dataset.k] + +t.dataset.d);
});

// Min. ortak ya da günlük limit: sınırlar içinde kaydet. Min. değişince bulunanlar baştan süzülür.
function setNum(k, v) {
  if (s.status === "running") return; // çalışırken değişmesin: min değişince bulunanlar silinir, gönderim döngüsü listesiz kalırdı
  const [lo, hi] = k === "min" ? [1, 1000] : [1, 100];
  s[k] = Math.max(lo, Math.min(hi, Math.round(v) || s[k]));
  chrome.storage.local.set({ min: s.min, cap: s.cap });
  if (k === "min") { resetMarks(); restore(); if (s.dry) scanOnce(); }
  render();
}
// Elle yazılan değer Enter'a basınca ya da kutudan çıkınca uygulanır
root.addEventListener("change", (e) => {
  const el = e.target;
  if (el.id === "min" || el.id === "cap") { setNum(el.id, parseInt(el.value, 10)); el.value = s[el.id]; }
});
// Yazarken LinkedIn'in klavye kısayolları (ör. "/" ile arama) tetiklenmesin
for (const ev of ["keydown", "keyup", "keypress"]) root.addEventListener(ev, (e) => e.stopPropagation());

// Hapı sürükleyerek istediğin yere taşı (konum hatırlanır)
// Konum hap boyutuna göre ekran içinde sıkıştırılır: pencere küçülünce ya da kayıtlı konum
// yeni boyuta uymayınca hap ekran dışında kaybolmaz. Boyut bilinemezse panel/hap varsayılanları.
const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
const clampPos = (l, b) => {
  const r = host.getBoundingClientRect?.();
  const w = r?.width || 296, h = r?.height || 44;
  const n = (v) => (Number.isFinite(+v) ? +v : 0);
  return {
    l: clamp(n(l), 0, Math.max(0, innerWidth - w)),
    b: clamp(n(b), 0, Math.max(0, innerHeight - h - 16)),
  };
};
const moveTo = (l, b) => {
  const p = clampPos(l, b);
  host.style.transform = "none";
  host.style.left = p.l + "px";
  host.style.bottom = p.b + "px";
  return p;
};
// Pencere küçülürse hapı sınır içine çek; sınırdaysa dokunma (ortalanmış varsayılan korunsun).
function keepInViewport() {
  const r = host.getBoundingClientRect?.();
  if (!r?.width && !r?.height) return;
  const right = r.right ?? r.left + r.width, bottom = r.bottom ?? r.top + r.height;
  if (r.left >= 0 && r.top >= 0 && right <= innerWidth && bottom <= innerHeight) return;
  chrome.storage.local.set({ pos: moveTo(r.left, innerHeight - bottom) });
}
addEventListener("resize", keepInViewport);
let drag = null;
root.addEventListener("pointerdown", (e) => {
  const pill = e.target.closest("#pill");
  if (!pill) return;
  const r = host.getBoundingClientRect();
  drag = { x: e.clientX, y: e.clientY, l: r.left, b: innerHeight - r.bottom, moved: false };
  pill.setPointerCapture(e.pointerId);
});
root.addEventListener("pointermove", (e) => {
  if (!drag) return;
  const dx = e.clientX - drag.x, dy = e.clientY - drag.y;
  if (!drag.moved && Math.hypot(dx, dy) < 5) return;
  drag.moved = true;
  moveTo(drag.l + dx, drag.b - dy);
  if (s.open) render(); // sürüklerken yön güncellensin
});
root.addEventListener("pointerup", () => {
  if (drag?.moved) {
    dragged = true; // hemen ardından gelen click paneli açmasın
    const r = host.getBoundingClientRect();
    chrome.storage.local.set({ pos: { l: r.left, b: innerHeight - r.bottom } });
    render();
  }
  drag = null;
});

// --- Sayfa takibi: sadece /mynetwork/ altında görün. Sayfa açılınca kendiliğinden hiçbir şey başlamaz. ---
// LinkedIn bir SPA: sayfa yenilenmeden adres değişir, o yüzden adresi izliyoruz.
let lastPath = location.pathname;
function leavePage() {
  armed = false;
  scanned = false;
  if (s.status === "running") stopRun();
  else closeProfileTab?.();
}
addEventListener("pagehide", leavePage);
setInterval(() => { // LinkedIn içeriği yeniden çizerken üstteki alanı silebilir, silinirse geri koy
  if (box && !box.isConnected && marks.length && onGrow()) {
    const f = firstConnect();
    if (f) try { ensureBox(f); } catch (e) { console.error("[Otomatik Bağlan]", e); }
  }
}, 1000);
setInterval(() => {
  if (location.pathname === lastPath) return;
  lastPath = location.pathname;
  leavePage(); // sayfadan çıkınca çalışan tur da durur; panel alanını gizler, armed kapanır, tekrar "Taramayı başlat" gerekir
  const on = onGrow();
  host.style.display = on ? "" : "none";
  if (on) { keepInViewport(); restoreWhenReady(); } // kayıtlı kişileri geri koy (tarama yapmaz); gizliyken küçülen pencerede ekran dışına taşma giderilir
}, 1000);

