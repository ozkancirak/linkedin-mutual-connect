const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");

const source = ["core", "panel"].map((name) =>
  fs.readFileSync(path.join(__dirname, "..", "src", name + ".js"), "utf8")
).join("\n");

test("Panel davet planında günlük ve haftalık kalan hakkı gözetir", () => {
  const marks = Array.from({ length: 20 }, () => ({ sent: false }));
  const { s, info, WEEK_CAP } = vm.runInNewContext(source + "\n;({ s, info, WEEK_CAP })", {
    marks,
    location: { pathname: "/mynetwork/" },
    chrome: { runtime: { getManifest: () => ({ version: "test" }) } },
    document: {
      createElement: () => ({ style: {}, attachShadow: () => ({ querySelector: () => ({}) }) }),
      body: { append() {} },
    },
  });
  Object.assign(s, { dry: false, cap: 20, today: 0, week: WEEK_CAP - 1 });
  assert.match(info(), /<b>1<\/b> kişiye davet/);
  s.week = WEEK_CAP;
  assert.match(info(), /Haftalık limite ulaşıldı/);
  Object.assign(s, { week: 30, today: 18 });
  assert.match(info(), /<b>2<\/b> kişiye davet/);
  s.today = s.cap;
  assert.match(info(), /Günlük limite ulaşıldı/);
  marks.forEach((m) => { m.sent = true; });
  assert.match(info(), /Gönderilecek kişi kalmadı/);
});
