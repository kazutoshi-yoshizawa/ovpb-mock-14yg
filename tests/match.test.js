// node tests/match.test.js ：試合の進み方（打ち出し・シュート・3 球・助け・やり直し・時間切れ）
"use strict";
var L = require("../js/logic.js"), T = require("../js/table.js"), M = require("../js/match.js"), H = require("./helper.js"), t = H.t, ok = H.ok, eq = H.eq;
function start(seed) { var m = M.create({ lineup: ["a", "b", "c", "d", "e"], crew: ["x", "y", "z"], seed: seed || 1 }); m.startHalf(1); m.update(10); return m; }
function play(seed) { var m = start(seed); m.launch(0.5); m.update(10); var b = m.active()[0]; b.launchedAt = -99999; return m; }
function put(m, x, y, vx, vy) { var b = m.active()[0]; b.x = b.px = x; b.y = b.py = y; b.vx = vx; b.vy = vy; b.touch = {}; return b; }
function run(m, ms, stop) { var ev = []; for (var i = 0; i < ms; i += 5) { ev = ev.concat(m.update(5)); if (stop && ev.some(function (e) { return e.t === stop; })) break; } return ev; }
function has(ev, k) { return ev.filter(function (e) { return e.t === k; }); }

t("長押しした長さで強さが変わり、離すと打ち出す", function () {
  function v(ms) { var m = start(); m.input.launch = true; run(m, ms); m.input.launch = false; return has(run(m, 50), "launch")[0].power; }
  var a = v(100), b = v(500), c = v(2000); ok(a < b && b < c, [a, b, c].join()); eq(c, 1);
});
t("3 秒放っておくと自動で打ち出す。それまで時計は動かない", function () {
  var m = start(); eq(has(run(m, 2900), "launch").length, 0); eq(m.time, 30000); eq(has(run(m, 200), "launch").length, 1); run(m, 500); ok(m.time < 30000);
});
t("前から押しっぱなしの指では打ち出しが始まらない", function () {
  var m = M.create({ lineup: ["a", "b", "c", "d", "e"], crew: ["x", "y", "z"], seed: 1 }); m.input.launch = true; m.startHalf(1); run(m, 1500); eq(m.lane.charging, false);
});
[["dunk", T.CX, T.RAMP.y + 18, -600], ["three", 34, T.THREE.gate + 10, -500], ["three", 340, T.THREE.gate + 10, -500], ["two", T.GOAL.x, T.GOAL.y + 10, 60]].forEach(function (c) {
  t("シュート " + c[0] + "（x=" + c[1] + "）が決まり、直前の選手にアシスト", function () {
    var m = play(); put(m, c[1], c[2], 0, c[3]).lastPost = 1; var e = has(run(m, 2500, "shot"), "shot")[0]; ok(e, "決まらない"); eq([e.kind, e.assist], [c[0], 1]); eq(m.score.hits.b, 3);
    run(m, 700); ok(m.active().length === 1 && !m.active()[0].fly, "ゴールの後ボールが戻らない");
  });
});
t("中央を遅く上がってもダンクにならない範囲外・横にずれた球も数えない", function () { var m = play(); put(m, T.CX + T.RAMP.half + 6, T.RAMP.y + 18, 0, -600); eq(has(run(m, 200), "shoot").length, 0); });
t("的を全部倒すと 3 球になり、15 秒後に 1 球へ戻る。その間は落ちてもすぐ戻る", function () {
  var m = play(3); m.score.targets = [true, true, false, true, true]; put(m, T.CX, T.targets[2].y - 19, 0, 260); eq(has(run(m, 400, "fast"), "fast").length, 1);
  run(m, 2500); ok(m.active().length + m.queue.length + (m.lane ? 1 : 0) === 3, "3 球にならない");
  m.active().forEach(function (b) { b.x = b.px = T.CX; b.y = b.py = T.DRAIN_Y - 22; b.vy = 300; }); var ev = run(m, 300); eq(has(ev, "turnover").length + has(ev, "retry").length, 0); ok(has(ev, "drain").every(function (e) { return e.quick; }));
  m.score.fast = 5; run(m, 1500); eq(m.active().length + m.queue.length + (m.lane ? 1 : 0), 1); eq(m.score.targets.some(Boolean), false);
});
t("端の穴はバルトが 1 ハーフ 2 回まで助け、3 回目は落ちる", function () {
  var m = play(4), n = 0;
  for (var i = 0; i < 2; i++) { put(m, 24, T.OUT.y - 18, 0, 200).out = false; if (has(run(m, 600, "balto"), "balto").length) n++; run(m, 700); ok(m.active().length === 1 && m.active()[0].y < T.flippers[0].y, "戻らない"); }
  eq(n, 2); put(m, 24, T.OUT.y - 18, 0, 200).out = false; m.active()[0].launchedAt = -99999; var ev = run(m, 1500, "turnover"); eq([has(ev, "balto").length, has(ev, "turnover").length], [0, 1]);
});
t("打ち出して 5 秒以内に落ちたら、時計を止めてやり直し（ターンオーバーにしない）", function () {
  var m = start(5); m.launch(0.5); m.update(10); m.score.pass = 4; put(m, T.CX, T.DRAIN_Y - 22, 0, 300); var ev = run(m, 300, "retry"); eq([has(ev, "retry").length, has(ev, "turnover").length, m.score.pass], [1, 0, 4]);
  var at = m.time; run(m, 300); if (m.frozen) eq(m.time, at); eq(has(run(m, 3000, "launch"), "launch").length, 1);
});
t("ブースト中は時計が止まる", function () { var m = play(6); m.score.boost = 8000; var at = m.time; run(m, 1000); eq(m.time, at); ok(m.score.boost <= 7000); });
t("時間切れ：フリッパーは止まり、落ちるまで得点は有効。そのあと必ず終わる", function () {
  for (var s = 1; s <= 30; s++) {
    var m = play(s); m.time = 50; m.input.left = m.input.right = true; var ev = run(m, 100); eq(has(ev, "timeup").length, 1); eq(m.world.flippers.some(function (f) { return f.up; }), false);
    ev = run(m, M.OVERTIME_MAX + 200, "halfend"); eq(has(ev, "halfend").length, 1, "終わらない"); eq(m.phase, "done");
  }
});
t("時間切れのあとのシュートはブザービーター", function () { var m = play(7); m.time = 5; run(m, 50); put(m, T.CX, T.RAMP.y + 18, 0, -600); eq(has(run(m, 1500, "shot"), "shot")[0].buzzer, true); });
t("60 秒の得点の記録が 60 個そろい、最後は最終得点", function () {
  var m = play(8), i, r = L.rng(8);
  for (var h = 1; h <= 2; h++) { if (h === 2) { m.nextHalf(["a", "b", "c", "d", "f"]); m.startHalf(2); } for (i = 0; i < 40000 && m.phase !== "done"; i++) { if (i % 20 === 0) { m.input.left = m.input.right = m.input.launch = r() < 0.4; } m.update(8); } }
  eq(m.timeline.length, 60); eq(m.timeline[59], m.score.score); ok(m.timeline.every(function (v, k) { return !k || v >= m.timeline[k - 1]; }));
});
H.done();
