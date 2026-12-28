// node tests/storage.test.js ：今日の記録（会場版）の保存・順位・日付ごとのリセット
"use strict";
var KEY = "ovpb_save_v1", box = {}, pass = 0, fail = 0;
function t(name, fn) { try { fn(); pass++; console.log("  ok  " + name); } catch (e) { fail++; console.log("  NG  " + name + "\n      " + (e && e.message)); } }
function eq(a, b, msg) { if (JSON.stringify(a) !== JSON.stringify(b)) throw new Error((msg || "") + " 期待 " + JSON.stringify(b) + " 実際 " + JSON.stringify(a)); }
global.window = {};
global.localStorage = { getItem: function (k) { return k in box ? box[k] : null; }, setItem: function (k, v) { box[k] = String(v); }, removeItem: function (k) { delete box[k]; } };
require("../js/storage.js");
var S = global.window.Store;
function load(d) { box[KEY] = JSON.stringify(d); return S.load(); }
var EMPTY = { date: "", seq: 0, top: [], timeline: null };

t("壊れた保存データ：day を初期の形に直し、正しい分は残す。以前の版のデータでも止まらない", function () {
  var good = { score: 1200, name: "たろう", no: 1 };
  var d = load({ day: { date: "2026-12-28", seq: 3, timeline: "x", top: [good, null, 5, "x", [], {}, { score: "900" }, { score: null }, { score: 3000 }] } });
  eq(d.day.top, [{ score: 3000, name: "", no: 0 }, good]); eq([d.day.date, d.day.seq, d.day.timeline], ["2026-12-28", 3, null]);
  eq(load({ day: { date: 5, seq: "x", top: "x" } }).day, EMPTY);
  eq(load({ day: [] }).day, EMPTY); eq(load({ day: null, appear: null }).appear, {});
  box[KEY] = "{こわれた"; eq(S.load().day, EMPTY);
  d = load({ stats: { plays: 4, best: 9000 }, bestTimeline: [1, 2], top: [{ score: 9000, date: "2026/12/24" }], cards: { p1: { met: true, exp: 30 } }, titles: ["x"], appear: { p1: 2 } });
  eq([d.day, d.appear, S.dayBest(new Date(2026, 11, 28))], [EMPTY, { p1: 2 }, 0]);   // 前の自己ベストは今日の記録に持ちこまない
});

t("今日の記録：足す・順位（同点は同じ順位）・名前・最高記録の進み方・日付が変わると新しくなる", function () {
  var D1 = new Date(2026, 11, 28, 14, 0), D2 = new Date(2026, 11, 28, 23, 59), D3 = new Date(2026, 11, 29, 0, 0);
  load({});
  eq(S.dayBest(D1), 0);
  var r = S.addScore(5000, "  たろう  ", [1, 5000], D1); eq([r.rank, r.total, r.prevBest, r.entry], [1, 1, 0, { score: 5000, name: "たろう", no: 1 }]);
  eq(S.day(D1).timeline, [1, 5000]);
  r = S.addScore(8000, "", [2, 8000], D1); eq([r.rank, r.total, r.prevBest, r.entry.name], [1, 2, 5000, "挑戦者 2"]);
  r = S.addScore(5000, "あいうえおかきくけこさしすせそ", [3, 5000], D2); eq([r.rank, r.total, r.prevBest, r.entry.name], [2, 3, 8000, "あいうえおかきくけこ"]);
  r = S.addScore(8000, "x\n y", [4, 8000], D2); eq([r.rank, r.entry.name], [1, "x y"]);
  eq(S.day(D2).top.map(function (t) { return t.no; }), [2, 4, 1, 3]);   // 同点は先に出した人が上
  eq(S.day(D2).timeline, [2, 8000]);                                    // 並んだだけでは入れ替えない
  eq(S.dayBest(D2), 8000);
  eq(JSON.parse(box[KEY]).day.top.length, 4);                           // 保存されている
  eq([S.dayBest(D3), S.day(D3)], [0, { date: "2026-12-29", seq: 0, top: [], timeline: null }]);   // 次の日は空から
  r = S.addScore(300, null, null, D3); eq([r.rank, r.total, r.entry.name, S.day(D3).timeline], [1, 1, "挑戦者 1", null]);
  S.resetDay(D3); eq([S.day(D3).top, S.day(D3).seq], [[], 0]);
});
console.log("\n" + pass + " 件通過・" + fail + " 件失敗"); process.exit(fail ? 1 : 0);
