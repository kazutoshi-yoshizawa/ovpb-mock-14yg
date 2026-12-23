/* 物理（DOM に頼らない）：ボール（円）と、線分・円・回転するフリッパーの当たり。
 * 1/240 秒の固定の刻みで進める。1 刻みで動く長さは最大 900/240＝3.75 で、ボールの半径 11 よりずっと短いので、
 * 壁を飛びこえることがない（フリッパーの先の動き 65×15/240＝4.1 と合わせても 8 以下）。 */
(function (root) {
  "use strict";
  var P = {};

  P.create = function (T, rng) {
    return {
      T: T, rng: rng || Math.random, balls: [], time: 0,
      flippers: T.flippers.map(function (f) {
        var s = f.side === "L" ? 1 : -1;
        return { side: f.side, s: s, x: f.x, y: f.y, a: T.FLIP.rest, w: 0, up: false };   // a：水平からの角度（下向きが正）。左右は s で鏡うつし
      }),
      hits: []        // この刻みで起きたこと（match.js が読んで空にする）
    };
  };
  P.addBall = function (w, x, y, vx, vy) {
    var b = { x: x, y: y, vx: vx || 0, vy: vy || 0, px: x, py: y, rot: 0, spin: 0, id: (w.nextId = (w.nextId || 0) + 1), touch: {} };
    w.balls.push(b); return b;
  };
  /** フリッパーの先の位置 */
  P.tip = function (T, f) { return { x: f.x + f.s * Math.cos(f.a) * T.FLIP.len, y: f.y + Math.sin(f.a) * T.FLIP.len }; };

  function capSpeed(b, max) { var v = Math.hypot(b.vx, b.vy); if (v > max) { b.vx *= max / v; b.vy *= max / v; } }

  /** 円（中心 cx,cy・半径 R）に当てる。(sx, sy)：当たった所の面の速さ。当たったら、面に向かう速さを返す（当たらなければ -1） */
  function bounce(b, cx, cy, R, e, kick, sx, sy) {
    var dx = b.x - cx, dy = b.y - cy, d2 = dx * dx + dy * dy;
    if (d2 >= R * R) return -1;
    var d = Math.sqrt(d2);
    if (d < 1e-6) { dx = 0; dy = -1; d = 1; }
    var nx = dx / d, ny = dy / d;
    b.x = cx + nx * R; b.y = cy + ny * R;
    var vn = (b.vx - sx) * nx + (b.vy - sy) * ny;
    if (vn >= 0) return 0;
    var out = -vn * e;
    if (kick && out < kick) out = kick;
    b.vx += (out - vn) * nx; b.vy += (out - vn) * ny;
    return -vn;
  }

  /** 1 刻み進める */
  P.step = function (w) {
    var T = w.T, dt = 1 / T.HZ, i, k;
    w.time += dt;
    for (i = 0; i < w.flippers.length; i++) {
      var f = w.flippers[i], F = T.FLIP, a0 = f.a;
      f.a = f.up ? Math.max(F.up, f.a - F.wUp * dt) : Math.min(F.rest, f.a + F.wDown * dt);
      f.w = (f.a - a0) / dt;                                   // 角の速さ（上がるとき負）
    }
    for (i = 0; i < w.balls.length; i++) stepBall(w, w.balls[i], dt);
    for (i = 0; i < w.balls.length; i++) for (k = i + 1; k < w.balls.length; k++) ballBall(w, w.balls[i], w.balls[k]);
  };

  function stepBall(w, b, dt) {
    var T = w.T, r = T.BALL_R, i;
    b.px = b.x; b.py = b.y;
    if (b.held) return;                                        // シュート中・ネットの中（match.js が動かす）
    b.vy += T.G * dt;
    capSpeed(b, T.VMAX);
    b.x += b.vx * dt; b.y += b.vy * dt;
    for (i = 0; i < T.walls.length; i++) {
      var s = T.walls[i], ex = s.x2 - s.x1, ey = s.y2 - s.y1;
      var t = ((b.x - s.x1) * ex + (b.y - s.y1) * ey) / (ex * ex + ey * ey);
      t = t < 0 ? 0 : t > 1 ? 1 : t;
      var qx = s.x1 + ex * t, qy = s.y1 + ey * t, R = r + s.r;
      if (Math.abs(b.x - qx) >= R || Math.abs(b.y - qy) >= R) continue;
      if (s.oneway) {                                          // 左上の側から来たときだけ壁になる
        var side = (b.px - s.x1) * -ey + (b.py - s.y1) * ex;   // 法線 (-ey, ex)… 下向きを正にそろえる
        if (side > -R * 0.6 * Math.hypot(ex, ey) || b.vx * -ey + b.vy * ex <= 0) continue;
      }
      var v = bounce(b, qx, qy, R, s.e, 0, 0, 0);
      if (v > 60) w.hits.push({ t: "wall", kind: s.kind, v: v, x: qx, y: qy, ball: b });
    }
    for (i = 0; i < T.circles.length; i++) {
      var c = T.circles[i], vc = bounce(b, c.x, c.y, r + c.r, c.e, c.kick, 0, 0);
      if (vc < 0 || (vc === 0 && !c.kick)) continue;
      if (c.kick && vc > 0) {                                  // はじく向きを少しだけ散らす（同じ道をくり返さない）
        var an = (w.rng() - 0.5) * 0.24, cs = Math.cos(an), sn = Math.sin(an), vx = b.vx;
        b.vx = vx * cs - b.vy * sn; b.vy = vx * sn + b.vy * cs;
      }
      if (vc > 0) w.hits.push({ t: "circle", kind: c.kind, i: c.i, v: vc, x: c.x, y: c.y, ball: b });
    }
    for (i = 0; i < w.flippers.length; i++) flipperHit(w, b, w.flippers[i]);
    capSpeed(b, T.VMAX);
    b.spin += (b.vx / r - b.spin) * Math.min(1, dt * 6);       // 見た目の回転
    b.rot += b.spin * dt;
  }

  function flipperHit(w, b, f) {
    var T = w.T, F = T.FLIP, ex = f.s * Math.cos(f.a) * F.len, ey = Math.sin(f.a) * F.len;
    var t = ((b.x - f.x) * ex + (b.y - f.y) * ey) / (F.len * F.len);
    t = t < 0 ? 0 : t > 1 ? 1 : t;
    var qx = f.x + ex * t, qy = f.y + ey * t;
    var om = f.w * f.s, sx = -om * (qy - f.y), sy = om * (qx - f.x);   // 当たった所の面の速さ（打ち返しの勢い）
    var v = bounce(b, qx, qy, T.BALL_R + F.r, F.e, 0, sx, sy);
    if (v < 0) return;
    b.onFlip = w.time;
    if (v > 60) w.hits.push({ t: "flipper", side: f.side, v: v, at: t, active: f.w < 0, x: qx, y: qy, ball: b });
  }

  function ballBall(w, a, b) {
    if (a.held || b.held) return;
    var dx = b.x - a.x, dy = b.y - a.y, d = Math.hypot(dx, dy), R = w.T.BALL_R * 2;
    if (d >= R) return;
    if (d < 1e-6) { dx = 0.01; dy = 1; d = 1; }
    var nx = dx / d, ny = dy / d, push = (R - d) / 2;
    a.x -= nx * push; a.y -= ny * push; b.x += nx * push; b.y += ny * push;
    var rel = (b.vx - a.vx) * nx + (b.vy - a.vy) * ny;
    if (rel >= 0) return;
    var j = -rel * 0.9;
    a.vx -= j * nx; a.vy -= j * ny; b.vx += j * nx; b.vy += j * ny;
    if (-rel > 80) w.hits.push({ t: "ball", v: -rel, x: (a.x + b.x) / 2, y: (a.y + b.y) / 2, ball: a });
  }

  if (typeof module !== "undefined" && module.exports) module.exports = P;
  else root.Physics = P;
})(typeof window !== "undefined" ? window : this);
