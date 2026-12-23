// テストの共通部分（外部ライブラリなし）
"use strict";
var pass = 0, fail = 0;
exports.t = function (name, fn) {
  try { fn(); pass++; console.log("  ok  " + name); }
  catch (e) { fail++; console.log("  NG  " + name + "\n      " + (e && e.message)); }
};
exports.eq = function (a, b, msg) { if (JSON.stringify(a) !== JSON.stringify(b)) throw new Error((msg || "") + " 期待 " + JSON.stringify(b) + " 実際 " + JSON.stringify(a)); };
exports.ok = function (v, msg) { if (!v) throw new Error(msg || "条件を満たさない"); };
exports.done = function () { console.log("\n" + pass + " 件通過・" + fail + " 件失敗"); process.exit(fail ? 1 : 0); };
exports.members = function () { global.window = global.window || {}; require("../data/members.js"); return global.window.MEMBERS; };
