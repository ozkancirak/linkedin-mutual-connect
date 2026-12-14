// Bağımlılıksız regresyon testleri: `node --test`
// src/send.js'i sanal ortamda sahte DOM ile yükler (core.test.js ile aynı düzen).
// noteSendBtn yalnızca görünür davet penceresinde (başlık: aria-label / aria-labelledby /
// görünür başlık) etiketi TAM beklenen ifadeyle eşleşen TEK adayı döndürür.
const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");

const src = fs.readFileSync(path.join(__dirname, "..", "src", "send.js"), "utf8");

// Bir düğmeyi taklit eder: production yalnız gerçek API'leri kullanır — aria-label/disabled
// öznitelikleri, iç/yazı metni, getClientRects() ve (aşağıda taklidi verilen) getComputedStyle.
const btn = ({ aria = "", text = "", visible = true, disabled = false, ariaDisabled = null, display, visibility } = {}) => ({
  getAttribute: (n) => (n === "aria-label" ? aria : n === "aria-disabled" ? ariaDisabled : null),
  innerText: text,
  textContent: text,
  disabled,
  clicked: 0,
  click() { this.clicked++; },
  getClientRects: () => (visible ? [{}] : []),
  _display: display,
  _visibility: visibility,
});

// Başlık / aria-labelledby hedefi öğesini taklit eder
const headingEl = ({ text = "", visible = true, display, visibility } = {}) => ({
  getAttribute: () => null,
  innerText: text,
  textContent: text,
  getClientRects: () => (visible ? [{}] : []),
  _display: display,
  _visibility: visibility,
});

// Bir pencereyi taklit eder: başlık kaynakları (ariaLabel / labelledBy+labelTexts / heading)
// gövde yazısından (text) ayrı tutulur; düğmeler ve başlıklar içinde aranır
const dialog = ({ ariaLabel = "", labelledBy = "", labelTexts = {}, text = "", buttons = [], visible = true, display, visibility, heading = null, headingVisible = true, headingDisplay, headingVisibility } = {}) => {
  const headings = heading == null ? [] : [headingEl({ text: heading, visible: headingVisible, display: headingDisplay, visibility: headingVisibility })];
  const labelEls = Object.fromEntries(Object.entries(labelTexts).map(([id, t]) => [id, headingEl({ text: t })]));
  return {
    getAttribute: (n) => (n === "aria-label" ? ariaLabel : n === "aria-labelledby" ? labelledBy : null),
    innerText: text,
    textContent: text,
    getClientRects: () => (visible ? [{}] : []),
    _display: display,
    _visibility: visibility,
    getRootNode: () => ({ getElementById: (id) => labelEls[id] || null }),
    querySelectorAll: (sel) => (sel.includes("button") ? [...buttons] : sel.includes("h1") || sel.includes("heading") ? headings : []),
    querySelector: () => buttons.find((b) => /kapat|close|dismiss/i.test((b.getAttribute("aria-label") || "") + " " + (b.innerText || ""))) || null,
  };
};

// Kök: pencere seçicisinde pencereler, düğme seçicisinde sayfa düğmeleri döner
const root = ({ dialogs = [], buttons = [] } = {}) => ({
  querySelectorAll: (sel) => (sel.includes("dialog") ? [...dialogs] : sel.includes("button") ? [...buttons] : []),
});

const makeDoc = ({ dialogs = [], pageButtons = [], shadowDialogs = null } = {}) => {
  const main = root({ dialogs, buttons: pageButtons });
  return {
    querySelectorAll: main.querySelectorAll,
    querySelector: (sel) => (sel === "#interop-outlet" && shadowDialogs ? { shadowRoot: root({ dialogs: shadowDialogs }) } : null),
    getElementById: () => null,
    body: { children: [] },
    dispatched: [],
    dispatchEvent(e) { this.dispatched.push(e); return true; },
  };
};

const load = (document) => vm.runInNewContext(src + "\n;({ noteSendBtn, closePopups })", {
  document,
  // Gerçek getComputedStyle taklidi: yalnız _display/_visibility alanlarına bakar
  getComputedStyle: (el) => ({ display: el._display || "block", visibility: el._visibility || "visible" }),
});

const TR_INVITE = "Davetinize not eklensin mi?";
const EN_INVITE = "Add a note to your invitation?";

test("TR davet penceresi (aria-label başlığı): görünür etkin 'Not olmadan gönder' bulunur", () => {
  const send = btn({ aria: "Not olmadan gönder", text: "Not olmadan gönder" });
  const d = dialog({ ariaLabel: TR_INVITE, text: "İsteğe bağlı not alanı", buttons: [btn({ text: "Kapat" }), btn({ text: "Not ekle" }), send] });
  assert.equal(load(makeDoc({ dialogs: [d] })).noteSendBtn(), send);
});

test("EN davet penceresi gölge DOM'da (görünür başlık): aria-label'dan 'Send without a note' bulunur", () => {
  const send = btn({ aria: "Send without a note", text: "" });
  const d = dialog({ heading: "  " + EN_INVITE + "\n", buttons: [btn({ aria: "Dismiss" }), btn({ text: "Add a note" }), send] });
  assert.equal(load(makeDoc({ shadowDialogs: [d] })).noteSendBtn(), send);
});

test("davet penceresindeki tek düz Send/Gönder bulunur (başlık ya da aria-labelledby)", () => {
  const tr = btn({ text: "Gönder" });
  const trDialog = dialog({ heading: TR_INVITE, buttons: [btn({ text: "Not ekle" }), btn({ text: "Vazgeç" }), tr] });
  assert.equal(load(makeDoc({ dialogs: [trDialog] })).noteSendBtn(), tr);

  const en = btn({ text: "Send" });
  const enDialog = dialog({ labelledBy: "invite-title", labelTexts: { "invite-title": EN_INVITE }, buttons: [btn({ text: "Add a note" }), btn({ text: "Cancel" }), en] });
  assert.equal(load(makeDoc({ dialogs: [enDialog] })).noteSendBtn(), en);

  // aria-labelledby iki öğeye bölünmüş başlık da kabul edilir
  const split = btn({ text: "Send" });
  const splitDialog = dialog({ labelledBy: "t1 t2", labelTexts: { t1: "Add a note to your", t2: "invitation?" }, buttons: [split] });
  assert.equal(load(makeDoc({ dialogs: [splitDialog] })).noteSendBtn(), split);
});

test("yeniden üretme: 'New message: please add a note' + Send/Close tıklanmaz", () => {
  const send = btn({ text: "Send" });
  const close = btn({ aria: "Close", text: "Close" });
  const d = dialog({ ariaLabel: "New message: please add a note", heading: "New message", text: "New message: please add a note", buttons: [close, send] });
  const api = load(makeDoc({ dialogs: [d] }));
  assert.equal(api.noteSendBtn(), null);
  api.closePopups();
  assert.equal(send.clicked, 0);
  assert.equal(close.clicked, 0);
});

test("gövde davet sorusunu içerse de mesaj penceresi davet sayılmaz", () => {
  for (const title of [TR_INVITE, EN_INVITE]) {
    const send = btn({ text: "Send without a note" });
    const close = btn({ aria: "Close", text: "Close" });
    const d = dialog({ ariaLabel: "New message", heading: "New message", text: "Merhaba! " + title + " Lütfen yanıt verin.", buttons: [close, send] });
    const api = load(makeDoc({ dialogs: [d] }));
    assert.equal(api.noteSendBtn(), null, title);
    api.closePopups();
    assert.equal(close.clicked, 0, title);
  }
});

test("genel 'add a note' / 'not ekle' başlığı davet sayılmaz", () => {
  const specs = [
    { ariaLabel: "Add a note" },
    { ariaLabel: "please add a note" },
    { heading: "Add a note" },
    { heading: "Not ekle" },
    { ariaLabel: "Not ekle" },
  ];
  for (const spec of specs) {
    const d = dialog({ ...spec, buttons: [btn({ text: "Send without a note" })] });
    assert.equal(load(makeDoc({ dialogs: [d] })).noteSendBtn(), null, JSON.stringify(spec));
  }
});

test("görünmez başlık ya da yanlış/eksik aria-labelledby davet sayılmaz", () => {
  const scenarios = [
    dialog({ heading: TR_INVITE, headingVisible: false, buttons: [btn({ text: "Not olmadan gönder" })] }),
    dialog({ heading: TR_INVITE, headingDisplay: "none", buttons: [btn({ text: "Not olmadan gönder" })] }),
    dialog({ labelledBy: "t", labelTexts: { t: "New message" }, heading: "New message", buttons: [btn({ text: "Send" })] }),
    dialog({ labelledBy: "yok", buttons: [btn({ text: "Send" })] }),
  ];
  for (const d of scenarios) assert.equal(load(makeDoc({ dialogs: [d] })).noteSendBtn(), null);
});

test("ilgili olmayan penceredeki düz Send/Gönder tıklanmaz", () => {
  for (const [title, label] of [["Yeni mesaj gönderin", "Gönder"], ["New message", "Send"]]) {
    const d = dialog({ heading: title, text: title, buttons: [btn({ aria: "Close" }), btn({ text: label })] });
    assert.equal(load(makeDoc({ dialogs: [d] })).noteSendBtn(), null, label);
  }
});

test("ilgili olmayan penceredeki ya da pencere dışındaki güçlü etiket tıklanmaz", () => {
  const inMessage = dialog({ heading: "New message", buttons: [btn({ text: "Send without a note" })] });
  assert.equal(load(makeDoc({ dialogs: [inMessage] })).noteSendBtn(), null);

  const pageBtn = btn({ text: "Not olmadan gönder" });
  assert.equal(load(makeDoc({ pageButtons: [pageBtn] })).noteSendBtn(), null);
  assert.equal(load(makeDoc({ dialogs: [], pageButtons: [pageBtn] })).noteSendBtn(), null);
});

test("görünmez ya da pasif davet düğmesi tıklanmaz", () => {
  const scenarios = [
    dialog({ heading: TR_INVITE, buttons: [btn({ text: "Not olmadan gönder", visible: false })] }),
    dialog({ heading: TR_INVITE, buttons: [btn({ text: "Not olmadan gönder", display: "none" })] }),
    dialog({ heading: TR_INVITE, buttons: [btn({ text: "Not olmadan gönder", visibility: "hidden" })] }),
    dialog({ heading: TR_INVITE, buttons: [btn({ text: "Not olmadan gönder", disabled: true })] }),
    dialog({ heading: TR_INVITE, buttons: [btn({ text: "Not olmadan gönder", ariaDisabled: "true" })] }),
    dialog({ heading: TR_INVITE, visible: false, buttons: [btn({ text: "Not olmadan gönder" })] }),
    dialog({ heading: TR_INVITE, display: "none", buttons: [btn({ text: "Not olmadan gönder" })] }),
  ];
  for (const d of scenarios) assert.equal(load(makeDoc({ dialogs: [d] })).noteSendBtn(), null);
});

test("güçlü + düz karışık ayrı adaylar reddedilir; aynı düğme iki etiketi taşıyorsa kabul edilir", () => {
  const strongFirst = dialog({ heading: TR_INVITE, buttons: [btn({ text: "Not olmadan gönder" }), btn({ text: "Send" })] });
  assert.equal(load(makeDoc({ dialogs: [strongFirst] })).noteSendBtn(), null);

  const plainFirst = dialog({ heading: EN_INVITE, buttons: [btn({ text: "Send" }), btn({ text: "Send without a note" })] });
  assert.equal(load(makeDoc({ dialogs: [plainFirst] })).noteSendBtn(), null);

  const acrossDialogs = makeDoc({
    dialogs: [
      dialog({ heading: TR_INVITE, buttons: [btn({ text: "Not olmadan gönder" })] }),
      dialog({ heading: EN_INVITE, buttons: [btn({ text: "Send" })] }),
    ],
  });
  assert.equal(load(acrossDialogs).noteSendBtn(), null);

  const bothLabels = btn({ aria: "Send", text: "Send without a note" });
  const single = dialog({ heading: EN_INVITE, buttons: [bothLabels] });
  assert.equal(load(makeDoc({ dialogs: [single] })).noteSendBtn(), bothLabels);
});

test("belirsizse tıklanmaz: birden çok güçlü ya da düz düğme", () => {
  const twoStrong = dialog({ heading: TR_INVITE, buttons: [btn({ text: "Not olmadan gönder" }), btn({ text: "Not eklemeden gönder" })] });
  assert.equal(load(makeDoc({ dialogs: [twoStrong] })).noteSendBtn(), null);

  const twoPlain = dialog({ heading: EN_INVITE, buttons: [btn({ text: "Send" }), btn({ text: "Send" })] });
  assert.equal(load(makeDoc({ dialogs: [twoPlain] })).noteSendBtn(), null);
});

test("etiketi tam ifade olmayan düğme tıklanmaz (ifade geçiyor ama eşit değil)", () => {
  const labels = ["Send without a note now", "Please send without a note", "Not olmadan gönder (önizleme)", "Not olmadan göndermek istiyorum", "Send now"];
  for (const label of labels) {
    const d = dialog({ heading: TR_INVITE, buttons: [btn({ text: label })] });
    assert.equal(load(makeDoc({ dialogs: [d] })).noteSendBtn(), null, label);
  }
  const ariaOnly = dialog({ heading: EN_INVITE, buttons: [btn({ aria: "Send without a note now" })] });
  assert.equal(load(makeDoc({ dialogs: [ariaOnly] })).noteSendBtn(), null);
});

test("son düğme kestirmesi yok: başka etiketli düğme tıklanmaz", () => {
  const withPreview = dialog({ heading: TR_INVITE, buttons: [btn({ text: "Not ekle" }), btn({ text: "Kapat" }), btn({ text: "Önizle" })] });
  assert.equal(load(makeDoc({ dialogs: [withPreview] })).noteSendBtn(), null);

  const withCancel = dialog({ heading: TR_INVITE, buttons: [btn({ text: "Not ekle" }), btn({ text: "Vazgeç" })] });
  assert.equal(load(makeDoc({ dialogs: [withCancel] })).noteSendBtn(), null);
});

test("closePopups yalnızca davet penceresini kapatır, Escape basmaz", () => {
  const inviteClose = btn({ aria: "Kapat", text: "Kapat" });
  const invite = dialog({ heading: TR_INVITE, buttons: [inviteClose, btn({ text: "Not olmadan gönder" })] });
  const otherClose = btn({ aria: "Close", text: "Close" });
  const other = dialog({ heading: "New message", text: EN_INVITE, buttons: [otherClose, btn({ text: "Send" })] });
  const doc = makeDoc({ dialogs: [other, invite] });
  load(doc).closePopups();
  assert.equal(inviteClose.clicked, 1);
  assert.equal(otherClose.clicked, 0);
  assert.equal(doc.dispatched.length, 0);
});

// --- Kartta davet hatası gösterimi: showInviteFailure / clearInviteFailure / markClone ---
test("kartta davet hatası: tek role=status metni güncellenir, gönderimde temizlenir, gönderilen/iptal karta yazılmaz", () => {
  const children = new Set();
  const feedback = {
    style: {},
    hidden: true,
    _attrs: {},
    setAttribute(n, v) { this._attrs[n] = v; },
    remove() { children.delete(this); },
  };
  const connectBtn = {
    style: {},
    textContent: "Bağlan",
    innerText: "Bağlan",
    disabled: false,
    getAttribute: (n) => (n === "aria-label" ? "Invite Ali Yılmaz to connect" : null),
  };
  const clone = {
    style: {},
    append: (el) => children.add(el),
    querySelectorAll: (sel) => (sel.includes("button") ? [connectBtn] : []),
  };
  const m = { clone };
  const api = vm.runInNewContext(src + "\n;({ showInviteFailure, clearInviteFailure, markClone })", {
    document: { createElement: () => feedback },
    isConnect: (b) => /connect|bağlan/i.test((b.getAttribute?.("aria-label") || "") + " " + (b.innerText || "")),
  });

  api.showInviteFailure(m, { why: "Davet e-posta doğrulaması istiyor" });
  assert.equal(feedback.textContent, "Davet e-posta doğrulaması istiyor");
  assert.equal(feedback._attrs.role, "status");
  assert.equal(feedback.hidden, false);
  assert.equal(children.size, 1);
  assert.equal(clone.style.flexDirection, "column");
  assert.match(clone.style.boxShadow, /cc1016/);

  api.showInviteFailure(m, "Davet onayı alınamadı"); // düz metin biçimi de kabul edilir, öğe çoğaltılmaz
  assert.equal(feedback.textContent, "Davet onayı alınamadı");
  assert.equal(children.size, 1);

  api.clearInviteFailure(m);
  assert.equal(children.size, 0);
  assert.equal(m.feedback, undefined);
  assert.equal(clone.style.flexDirection, "");

  api.showInviteFailure(m, { why: "tekrar hata" });
  assert.equal(children.size, 1);
  api.markClone(m); // gönderim onayı: hata metni kalkar, düğme "Gönderildi" olur
  assert.equal(children.size, 0);
  assert.equal(connectBtn.textContent, "Gönderildi");
  assert.equal(connectBtn.disabled, true);

  m.sent = true;
  api.showInviteFailure(m, { why: "gönderildi sonrası hata yazılmaz" });
  assert.equal(children.size, 0);
  m.sent = false;
  api.showInviteFailure(m, { why: "Durduruldu: işlem iptal edildi", cancelled: true });
  assert.equal(children.size, 0);
  api.showInviteFailure(m, {});
  assert.equal(children.size, 0);
});
