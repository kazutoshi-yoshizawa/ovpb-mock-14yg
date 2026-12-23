/* ボールの見た目：「連続」の段階（match.js の streak）に合わせて、光の尾 → 炎 → 虹 と派手になる。描くだけで、ボールの動きと得点には触らない。
 * 点滅は作らない：炎は形がゆらぐだけ、虹はボールに対する色の並びがいつも同じ（尾は縞、ふちの輪はゆっくり回る）。
 * 金色は HC 専用なので使わない。粒は最初に作った分を使い回す。 */
(function () {
  "use strict";
  var R = window.Table.BALL_R, PI2 = Math.PI * 2;
  var RAINBOW = ["#FF453A", "#FF9F2E", "#F4F06A", "#3DDC6A", "#38A8FF", "#B56BFF"];
  var RAINBOW_RGB = ["255,69,58", "255,159,46", "244,240,106", "61,220,106", "56,168,255", "181,107,255"];
  var FIRE = ["#FF6A1A", "#FF3D12", "#FFB38A", "#FF8A3C"];
  var TRAIL_MS = [0, 0, 270, 250, 300], TRAIL_MS_REDUCE = 70;     // 尾の長さ（段階ごと）
  var MAX_BITS = 48, FADE_MS = 130, GHOST_MS = 600;               // 粒の上限／段階の入れかわり／落としたときに、しぼんで消えるまで
  var BF = { reduce: false }, balls = {}, bits = [], ghosts = [], time = 0, art = {}, nextBit = 0;
  for (var n = 0; n < MAX_BITS; n++) bits.push({ on: false });

  BF.reset = function () { balls = {}; ghosts = []; bits.forEach(function (p) { p.on = false; }); };
  /** 選手に当たったときの輪・火花の色（段階 1・2 はふつうの色なので null） */
  BF.hitColors = function (stage) {
    return stage === 4 ? { rings: RAINBOW_RGB, sparks: RAINBOW } : stage === 3 ? { rings: ["255,70,20", "255,120,40", "255,190,150"], sparks: FIRE } : null;
  };

  /* ---------- 絵の部品 ---------- */
  function glow(g, c, rgb) {
    var q = g.createRadialGradient(c, c, 0, c, c, c);
    q.addColorStop(0, "rgba(" + rgb + ",.95)"); q.addColorStop(0.45, "rgba(" + rgb + ",.5)"); q.addColorStop(1, "rgba(" + rgb + ",0)");
    g.fillStyle = q; g.fillRect(0, 0, c * 2, c * 2);
  }
  /** offscreen(w, h, fn)：game.js の、画面の大きさに合わせて描く関数 */
  BF.build = function (offscreen) {
    art.warm = offscreen(32, 32, function (g) { glow(g, 16, "255,130,40"); });
    art.fire = offscreen(32, 32, function (g) { glow(g, 16, "255,72,16"); });
    art.white = offscreen(32, 32, function (g) { glow(g, 16, "255,240,250"); });
    var c = R + 14;
    art.ring = offscreen(c * 2, c * 2, function (g) {              // 虹の輪：外側ほどうすい
      [[R + 6, 15, 0.13], [R + 4, 9, 0.28], [R + 2.4, 4.8, 1]].forEach(function (k) {
        g.lineWidth = k[1]; g.globalAlpha = k[2];
        for (var i = 0; i < 60; i++) { g.strokeStyle = "hsl(" + i * 6 + ",96%,63%)"; g.beginPath(); g.arc(c, c, k[0], i / 60 * PI2, (i + 1.15) / 60 * PI2); g.stroke(); }
      });
    });
  };
  function stamp(g, c, x, y, r) { g.drawImage(c, x - r, y - r, r * 2, r * 2); }

  /* ---------- 進める ---------- */
  function addBit(x, y, vx, vy, star, color) {
    var p = bits[nextBit]; nextBit = (nextBit + 1) % MAX_BITS;     // いっぱいなら、いちばん古い粒を使い直す
    p.on = true; p.x = x; p.y = y; p.vx = vx; p.vy = vy; p.star = star; p.color = color; p.t = 0;
    p.life = (star ? 480 : 380) + Math.random() * 220; p.r = star ? 3.2 + Math.random() * 3 : 1.3 + Math.random() * 1.5;
  }
  BF.update = function (dt, list, stage) {
    time += dt;
    var seen = {}, ease = 1 - Math.exp(-dt / FADE_MS), max = BF.reduce ? TRAIL_MS_REDUCE : TRAIL_MS[stage];
    list.forEach(function (b) {
      seen[b.id] = true;
      var q = balls[b.id] || (balls[b.id] = { pts: [], w: [0, 0, 0, 0, 0], fx: 0, fy: -1, len: 16, spawn: 0 }), i, last = q.pts[q.pts.length - 1];
      for (i = 2; i <= 4; i++) q.w[i] += ((i === stage ? 1 : 0) - q.w[i]) * ease;
      if (last && Math.hypot(b.x - last.x, b.y - last.y) > 70) { q.pts = []; last = null; }     // 別の所へ移された
      if (stage > 1 && (!last || Math.hypot(b.x - last.x, b.y - last.y) > 3)) q.pts.push({ x: b.x, y: b.y, t: 0 });
      q.x = b.x; q.y = b.y; q.max = max || q.max || 1;
      var vx = b.vx, vy = b.vy; if (b.held) { vx = 0; vy = 0; }    // 炎のなびく向き：進む向きの反対＋上（向きは急に変えない）
      var tx = -vx / 330, ty = -vy / 330 - 0.75, k = 1 - Math.exp(-dt / 70), d = Math.hypot(tx, ty) || 1;
      q.fx += (tx / d - q.fx) * k; q.fy += (ty / d - q.fy) * k; q.len += (13 + Math.min(15, Math.hypot(vx, vy) / 38) - q.len) * k;
      if (stage < 3 || BF.reduce) return;
      q.spawn -= dt;
      if (q.spawn > 0) return;
      q.spawn = 50 + 14 * list.length;
      var a = Math.random() * PI2, sx = b.x + Math.cos(a) * R, sy = b.y + Math.sin(a) * R;
      if (stage === 3) addBit(sx, sy, q.fx * 0.05 + (Math.random() - 0.5) * 0.06, q.fy * 0.05 - 0.05, false, FIRE[nextBit % FIRE.length]);
      else addBit(sx, sy, Math.cos(a) * 0.035, Math.sin(a) * 0.035, true, RAINBOW[nextBit % RAINBOW.length]);
    });
    Object.keys(balls).forEach(function (id) {
      var q = balls[id];
      q.pts.forEach(function (p) { p.t += dt; });
      while (q.pts.length && q.pts[0].t > q.max) q.pts.shift();
      if (!seen[id] && !q.pts.length) delete balls[id];            // 消えたボールは、尾が消えてから忘れる
    });
    bits.forEach(function (p) { if (p.on) { p.t += dt; p.x += p.vx * dt; p.y += p.vy * dt; p.on = p.t < p.life; } });
    ghosts = ghosts.filter(function (q) { q.t += dt; return q.t < GHOST_MS; });
  };
  /** 落として 0 に戻った：その場で小さくしぼんで消える */
  BF.end = function (x, y, stage) {
    if (stage < 2) return;
    ghosts.push({ x: x, y: Math.min(y, window.Table.H - 26), stage: stage, t: 0 });
    if (!BF.reduce && stage > 2) for (var i = 0; i < 8; i++) addBit(x + (Math.random() - 0.5) * 22, window.Table.H - 26, (Math.random() - 0.5) * 0.07, -0.04 - Math.random() * 0.06, stage === 4, stage === 4 ? RAINBOW[i % 6] : FIRE[i % 4]);
  };

  /* ---------- 描く ---------- */
  /** 通った道を等間隔の点にする（いまの位置が先頭。k：0＝ボール、1＝尾の先） */
  function path(q, gap, most) {
    var out = [], pts = q.pts, i, px = q.x, py = q.y, pt = 0, need = 0;
    for (i = pts.length - 1; i >= 0 && out.length < most; i--) {
      var p = pts[i], dx = p.x - px, dy = p.y - py, d = Math.hypot(dx, dy);
      while (d > 0 && need <= d && out.length < most) { var f = need / d; out.push({ x: px + dx * f, y: py + dy * f, k: Math.min(1, (pt + (p.t - pt) * f) / q.max) }); need += gap; }
      need -= d; px = p.x; py = p.y; pt = p.t;
    }
    return out;
  }
  function glowTrail(g, q, img, w, r0, alpha, sway) {
    path(q, 8, 28).forEach(function (p, i) {
      var a = 1 - p.k, s = sway ? Math.sin(time / 110 - i * 0.7) * sway * p.k : 0;
      g.globalAlpha = w * alpha * a; stamp(g, img, p.x + s, p.y + s * 0.4, r0 * (0.35 + 0.65 * a));
    });
  }
  function rainbowTrail(g, q, w) {
    var ps = path(q, 11, 24), n = ps.length, i, c;
    if (n < 2) return;
    ps.forEach(function (p, i) {                                    // 進む向きに直角な向き
      var a = ps[Math.max(0, i - 1)], b = ps[Math.min(n - 1, i + 1)], dx = b.x - a.x, dy = b.y - a.y, d = Math.hypot(dx, dy) || 1;
      p.nx = -dy / d; p.ny = dx / d; p.h = R * 0.95 * (1 - 0.55 * p.k);
    });
    g.lineCap = "butt";
    for (i = 0; i < n - 1; i++) {
      var p = ps[i], u = ps[i + 1]; g.globalAlpha = w * 0.78 * (1 - p.k); g.lineWidth = p.h / 3 + 0.4;
      for (c = 0; c < 6; c++) { var o = (c - 2.5) / 3; g.strokeStyle = RAINBOW[c]; g.beginPath(); g.moveTo(p.x + p.nx * p.h * o, p.y + p.ny * p.h * o); g.lineTo(u.x + u.nx * u.h * o, u.y + u.ny * u.h * o); g.stroke(); }
    }
  }
  /** 尾（ボールより奥に、まとめて先に描く） */
  BF.drawTrails = function (g) {
    Object.keys(balls).forEach(function (id) {
      var q = balls[id], z = BF.reduce ? 0.5 : 1;
      if (!q.pts.length) return;
      if (q.w[2] > 0.02) glowTrail(g, q, art.warm, q.w[2], 14, 0.75 * z, 0);
      if (q.w[3] > 0.02) glowTrail(g, q, art.fire, q.w[3], 16, 0.55 * z, BF.reduce ? 0 : 5);
      if (q.w[4] > 0.02) rainbowTrail(g, q, q.w[4] * z);
    });
    g.globalAlpha = 1;
  };
  /** 炎の形 1 枚：前は丸く、後ろに 5 本の舌。長さだけがゆっくりゆらぐ */
  function flame(g, r, len, seed, color) {
    var N = 5, i, a0 = 1.75, step = a0 * 2 / N;
    g.fillStyle = color; g.beginPath(); g.arc(0, 0, r, a0, PI2 - a0);
    for (i = 0; i < N; i++) {
      var m = -a0 + step * (i + 0.5), e = m + step / 2, side = Math.abs(m) / a0;
      var l = r + len * (1 - 0.72 * side) * (1 + 0.2 * Math.sin(time / 95 + i * 2.1 + seed) + 0.1 * Math.sin(time / 160 + i * 1.3));
      var ta = m * 0.62 + 0.07 * Math.sin(time / 170 + i + seed);
      g.quadraticCurveTo(Math.cos(m - step * 0.1) * (r + len * 0.25), Math.sin(m - step * 0.1) * (r + len * 0.25), Math.cos(ta) * l, Math.sin(ta) * l);
      g.quadraticCurveTo(Math.cos(m + step * 0.25) * (r + len * 0.2), Math.sin(m + step * 0.25) * (r + len * 0.2), Math.cos(e) * r, Math.sin(e) * r);
    }
    g.closePath(); g.fill();
  }
  function flames(g, x, y, fx, fy, len, w, z, seed, dying) {
    g.save(); g.globalAlpha = w * 0.5; stamp(g, art.fire, x, y, (R + 15) * z);
    g.translate(x, y); g.rotate(Math.atan2(fy, fx)); g.scale(z, z); g.globalAlpha = w * 0.92;
    flame(g, R + 4, len * w, seed, "#E5340C"); flame(g, R + 2.6, len * 0.68 * w, seed + 1, "#FF7A1A"); if (!dying) flame(g, R + 1.2, len * 0.36 * w, seed + 2, "#FFD2AE");   // いちばん内側の明るい色は、ボールのふちにだけ見える
    g.restore();
  }
  function rim(g, x, y, r, w, color, alpha) { g.globalAlpha = alpha; g.lineWidth = w; g.strokeStyle = color; g.beginPath(); g.arc(x, y, r, 0, PI2); g.stroke(); }
  function rainbowRing(g, x, y, z, w) {
    g.save(); g.globalAlpha = w; g.translate(x, y); g.rotate(BF.reduce ? 0 : time * 0.0021);   // 1 周 3 秒
    var c = art.ring; g.drawImage(c, -c.uw * z / 2, -c.uh * z / 2, c.uw * z, c.uh * z); g.restore();
  }
  /** ボールのすぐ後ろの光・炎・輪（このあと game.js がボールの柄を上に描く） */
  BF.drawBehind = function (g, b, z) {
    var q = balls[b.id]; if (!q) return;
    var w = q.w;
    if (w[2] > 0.02) { g.globalAlpha = w[2] * 0.6; stamp(g, art.warm, b.x, b.y, (R + 10) * z); rim(g, b.x, b.y, (R + 1.6) * z, 3.2, "#FFA552", w[2]); }
    if (w[3] > 0.02) {
      if (BF.reduce) { rim(g, b.x, b.y, (R + 4.4) * z, 2.4, "#FFC4A0", w[3]); rim(g, b.x, b.y, (R + 1.8) * z, 4, "#FF3D12", w[3]); }
      else flames(g, b.x, b.y, q.fx, q.fy, q.len, w[3], z, b.id);
    }
    if (w[4] > 0.02) { if (!BF.reduce) { g.globalAlpha = w[4] * 0.4; stamp(g, art.white, b.x, b.y, (R + 17) * z); } rainbowRing(g, b.x, b.y, z, w[4]); }
    g.globalAlpha = 1;
  };
  /** 粒と、落としたあとのしぼむ炎・虹 */
  BF.drawFront = function (g) {
    bits.forEach(function (p) {
      if (!p.on) return;
      var k = p.t / p.life, r = p.r * (p.star ? Math.sin(Math.PI * Math.min(1, k * 0.8 + 0.2)) : 1 - 0.6 * k);
      g.globalAlpha = Math.min(1, (1 - k) * 1.6); g.fillStyle = p.color; g.beginPath();
      if (p.star) { var s = r * 0.28; g.moveTo(p.x, p.y - r); g.lineTo(p.x + s, p.y - s); g.lineTo(p.x + r, p.y); g.lineTo(p.x + s, p.y + s); g.lineTo(p.x, p.y + r); g.lineTo(p.x - s, p.y + s); g.lineTo(p.x - r, p.y); g.lineTo(p.x - s, p.y - s); g.closePath(); }
      else g.arc(p.x, p.y, r, 0, PI2);
      g.fill();
    });
    ghosts.forEach(function (q) {
      var k = 1 - q.t / GHOST_MS, z = 0.25 + 0.75 * k, w = Math.min(1, k * 1.5);
      if (q.stage === 3 && !BF.reduce) flames(g, q.x, q.y, 0, -1, 22, w, z, 1, true);
      else if (q.stage === 4) rainbowRing(g, q.x, q.y, z, w);
      else rim(g, q.x, q.y, (R + 2) * z, 4 * k + 0.5, q.stage === 3 ? "#FF3D12" : "#FFA552", w);
    });
    g.globalAlpha = 1;
  };
  /** 確かめ用：いま動いている粒の数 */
  BF.count = function () { return bits.filter(function (p) { return p.on; }).length; };

  window.BallFX = BF;
})();
