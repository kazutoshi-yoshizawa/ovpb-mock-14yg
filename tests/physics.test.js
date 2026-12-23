// node tests/physics.test.js ：すり抜けない・打ち返せる・台の外へ出ない・止まったら助けが入る
"use strict";
var L = require("../js/logic.js"), T = require("../js/table.js"), P = require("../js/physics.js"), M = require("../js/match.js"), H = require("./helper.js"), t = H.t, ok = H.ok, eq = H.eq;
function segDist(px, py, w) { var dx = w.x2 - w.x1, dy = w.y2 - w.y1, k = Math.max(0, Math.min(1, ((px - w.x1) * dx + (py - w.y1) * dy) / (dx * dx + dy * dy))); return Math.hypot(px - w.x1 - k * dx, py - w.y1 - k * dy); }
function side(px, py, w) { return (w.x2 - w.x1) * (py - w.y1) - (w.y2 - w.y1) * (px - w.x1); }
function crossesSeg(ax, ay, bx, by, w) {
  var a = side(ax, ay, w), b = side(bx, by, w), v = { x1: ax, y1: ay, x2: bx, y2: by };
  return a * b < 0 && side(w.x1, w.y1, v) * side(w.x2, w.y2, v) < 0;
}
function newMatch(seed) { return M.create({ lineup: ["a", "b", "c", "d", "e"], crew: ["x", "y", "z"], seed: seed }); }

console.log("壁・ポスト");
t("最高速で全部の壁に両側から 7 方向でぶつけても、中心が壁を越えない", function () {
  T.walls.forEach(function (w, n) {
    if (w.oneway || w.kind === "floor") return;
    var len = Math.hypot(w.x2 - w.x1, w.y2 - w.y1), nx = -(w.y2 - w.y1) / len, ny = (w.x2 - w.x1) / len;
    if (len < 25) return;
    [1, -1].forEach(function (s) {
      for (var a = -3; a <= 3; a++) {
        var world = P.create(T, L.rng(1)), mx = (w.x1 + w.x2) / 2, my = Math.min(T.LANE.y, (w.y1 + w.y2) / 2), an = a * 0.35;
        if (Math.abs(w.x1 - w.x2) < 1) mx = w.x1;
        var x = mx + nx * s * 24, y = my + ny * s * 24, vx = -nx * s, vy = -ny * s;
        var b = P.addBall(world, x, y, (vx * Math.cos(an) - vy * Math.sin(an)) * T.VMAX, (vx * Math.sin(an) + vy * Math.cos(an)) * T.VMAX);
        for (var i = 0; i < 24; i++) { var ox = b.x, oy = b.y; P.step(world); ok(!crossesSeg(ox, oy, b.x, b.y, w), "壁 " + n + "（" + w.kind + "）を越えた"); }
      }
    });
  });
});
t("最高速で選手ポスト・HC に 24 方向からぶつけても、めり込んだまま通り抜けない", function () {
  T.circles.filter(function (c) { return c.kind === "post" || c.kind === "hc"; }).forEach(function (c) {
    for (var k = 0; k < 24; k++) {
      var a = k / 24 * Math.PI * 2, world = P.create(T, L.rng(2)), R = c.r + T.BALL_R, x = c.x + Math.cos(a) * (R + 8), y = c.y + Math.sin(a) * (R + 8);
      if (x < 20 || x > 350) continue;
      var b = P.addBall(world, x, y, -Math.cos(a) * T.VMAX, -Math.sin(a) * T.VMAX), min = 1e9;
      for (var i = 0; i < 20; i++) { P.step(world); min = Math.min(min, Math.hypot(b.x - c.x, b.y - c.y)); }
      ok(min > R - 5, "中心から " + min.toFixed(1) + " まで入った");
    }
  });
});
t("速さの上限を超えない・1 刻みで動く長さはボールの半径より短い", function () {
  ok(T.VMAX / T.HZ < T.BALL_R / 2);
  for (var s = 1; s <= 5; s++) {
    var m = newMatch(s), r = L.rng(s); m.startHalf(1);
    for (var i = 0; i < 3000; i++) { if (i % 7 === 0) m.input.left = m.input.right = r() < 0.5; m.update(10); m.active().forEach(function (b) { if (!b.fly) ok(Math.hypot(b.vx, b.vy) < T.VMAX * 1.11, "速すぎる"); }); }
  }
});
t("一方通行のゲート：打ち出したボールは台へ出て、台から通り道へは戻らない", function () {
  [0, 0.25, 0.5, 0.75, 1].forEach(function (pw) {
    var m = newMatch(5); m.startHalf(1); m.update(20); m.launch(pw);
    var out = false; for (var i = 0; i < 300 && !out; i++) { m.update(10); out = m.active().some(function (b) { return b.x < T.RIGHT; }); }
    ok(out, "強さ " + pw + " で台に出ない");
  });
  for (var k = 0; k < 40; k++) {
    var w = P.create(T, L.rng(k)), b = P.addBall(w, 335, 70 + k, 300 + k * 10, 40 + k * 8);
    for (var i = 0; i < 480 && b.y < T.LANE.y; i++) { P.step(w); ok(!(b.x > T.RIGHT + 4 && b.y > 175), "台から通り道に入った"); }
  }
});

console.log("フリッパー");
t("上げればボールを上へ打ち返せる（まん中は手前の選手ポストの高さまで、根元と先端は的の高さまで）", function () {
  ["L", "R"].forEach(function (sd, n) {
    [0.35, 0.5, 0.65, 0.8, 0.95].forEach(function (k) {
      var w = P.create(T, L.rng(3)), f = w.flippers[n], x = f.x + f.s * Math.cos(f.a) * T.FLIP.len * k, y = f.y + Math.sin(f.a) * T.FLIP.len * k - 30;
      var b = P.addBall(w, x, y, 0, 60), top = 1e9;
      for (var i = 0; i < 480; i++) { if (i === 18) f.up = true; if (i === 60) f.up = false; P.step(w); top = Math.min(top, b.y); }
      ok(top < (k < 0.5 || k > 0.9 ? T.targets[0].y : T.posts[0].y), sd + " t=" + k + "：高さ " + top.toFixed(0) + " までしか上がらない");
    });
  });
});
t("最高速で落ちてきたボールが、止まっている・上がる途中・上がりきったフリッパーをすり抜けない", function () {
  [0, 1].forEach(function (n) {
    for (var up = -1; up < 24; up += 1) [0.15, 0.4, 0.7, 0.9].forEach(function (k) {
      var w = P.create(T, L.rng(4)), f = w.flippers[n]; if (up === 23) { f.a = T.FLIP.up; f.up = true; }
      var x = f.x + f.s * Math.cos(f.a) * T.FLIP.len * k, b = P.addBall(w, x, f.y + Math.sin(f.a) * T.FLIP.len * k - 50, 0, T.VMAX);
      for (var i = 0; i < 30; i++) {
        if (i === up) f.up = true; P.step(w);
        var lx = (b.x - f.x) * f.s, ly = b.y - f.y, along = lx * Math.cos(f.a) + ly * Math.sin(f.a), off = -lx * Math.sin(f.a) + ly * Math.cos(f.a);
        ok(!(along > 0 && along < T.FLIP.len && off > 0), "フリッパーの下へ抜けた（上げ始め " + up + "・位置 " + k + "）");
      }
    });
  });
});

console.log("台の外・助け");
t("でたらめに動かした 60 ハーフで、ボールが台の外へ出ない・壁に埋まらない", function () {
  for (var s = 1; s <= 60; s++) {
    var m = newMatch(s), r = L.rng(s + 500); m.startHalf(1);
    for (var i = 0; i < 6000 && m.phase !== "done"; i++) {
      if (i % 9 === 0) { m.input.left = r() < 0.5; m.input.right = r() < 0.5; m.input.launch = r() < 0.5; }
      m.update(12);
      m.active().forEach(function (b) {
        if (b.held) return;
        ok(b.x > T.LEFT + 6 && b.x < 396 - 6 && b.y > T.TOP + 5 && b.x === b.x, "外 " + b.x.toFixed(1) + "," + b.y.toFixed(1));
        T.walls.forEach(function (w) { if (!w.oneway && w.kind !== "floor") ok(segDist(b.x, b.y, w) > 4, "壁に埋まった " + w.kind + " " + b.x.toFixed(1) + "," + b.y.toFixed(1)); });
      });
    }
    eq(m.phase, "done", "終わらない");
  }
});
t("止まったボールは弾き直す", function () {
  var m = newMatch(8); m.startHalf(1); m.update(20); m.launch(0.5); m.update(20);
  var b = m.active()[0], n = 0; b.launchedAt = -99999;
  for (var i = 0; i < 400 && !n; i++) { b.x = T.CX; b.y = 330; b.vx = b.vy = 0; m.update(10).forEach(function (e) { if (e.t === "nudge") n++; }); }
  ok(n, "助けが入らない"); ok(i < 200, "遅い"); ok(b.vy < -200);
});
t("狭い所を回り続けるボールも弾き直す", function () {
  var m = newMatch(9); m.startHalf(1); m.update(20); m.launch(0.5); m.update(20);
  var b = m.active()[0], n = 0;
  for (var i = 0; i < 900 && !n; i++) { b.x = T.CX + 22 * Math.cos(i / 9); b.y = 335 + 22 * Math.sin(i / 9); b.vx = b.vy = 0; m.update(10).forEach(function (e) { if (e.t === "nudge") n++; }); }
  ok(n, "助けが入らない");
});
H.done();
