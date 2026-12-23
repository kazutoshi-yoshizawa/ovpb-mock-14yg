/* 画面全体の演出（紙ふぶき・花火）。1 枚の Canvas にまとめて描く。
 * 粒があるあいだだけ動き、なければ止まる。粒の数には上限がある。点滅はしない（ゆっくり消えるだけ）。 */
(function () {
  "use strict";
  var COLORS_OW = ["#ED6D00", "#FF9A3C", "#ffffff", "#ED6D00", "#FFC870", "#ffffff"];
  var cv = null, g = null, W = 0, H = 0, dpr = 1, parts = [], running = false, last = 0;
  var MAX = (window.Logic && window.Logic.FX_SCREEN_BUDGET) || 220;

  function setup() {
    if (cv) return;
    cv = document.createElement("canvas");
    cv.className = "fx-screen";
    document.getElementById("app").appendChild(cv);
    g = cv.getContext("2d");
    resize();
    window.addEventListener("resize", resize);
  }
  function resize() {
    if (!cv) return;
    var r = cv.parentNode.getBoundingClientRect();
    dpr = Math.min(window.devicePixelRatio || 1, 2);
    W = r.width; H = r.height;
    cv.width = Math.round(W * dpr); cv.height = Math.round(H * dpr);
  }
  function room(n) { return Math.max(0, Math.min(n, MAX - parts.length)); }
  function start() {
    if (running) return;
    running = true; last = performance.now();
    requestAnimationFrame(frame);
  }
  function frame(now) {
    var dt = Math.min(40, now - last); last = now;
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    g.clearRect(0, 0, W, H);
    parts = parts.filter(function (p) {
      p.t += dt;
      if (p.kind === "fly") {                        // 目的地へ飛んでいく粒（はじめゆっくり、だんだん速く）
        var k = Math.max(0, Math.min(1, p.t / p.life)), e = k * k;
        p.x = p.x0 + (p.x1 - p.x0) * e + Math.sin(k * Math.PI) * p.bend; p.y = p.y0 + (p.y1 - p.y0) * e;
        return p.t < p.life;
      }
      if (p.t < 0) return true;                      // まだ出番ではない（遅れて出る粒）
      if (p.kind === "spark") { p.vx *= 0.985; p.vy = p.vy * 0.985 + 0.00035 * dt; }
      else { p.vy = Math.min(p.vy + 0.00045 * dt, 0.32); p.vx += Math.sin((p.t + p.ph) / 260) * 0.0016 * dt; }
      p.x += p.vx * dt; p.y += p.vy * dt; p.rot += p.vr * dt;
      return p.t < p.life && p.y < H + 30;
    });
    for (var i = 0; i < parts.length; i++) {
      var p = parts[i];
      if (p.t < 0) continue;
      var a = p.kind === "fly" ? 1 : Math.min(1, (p.life - p.t) / 500);
      g.globalAlpha = a;
      g.fillStyle = p.color;
      if (p.kind === "spark" || p.kind === "fly") {
        g.setTransform(dpr, 0, 0, dpr, 0, 0);
        g.beginPath(); g.arc(p.x, p.y, p.w, 0, Math.PI * 2); g.fill();
      } else {
        var c = Math.cos(p.rot), s = Math.sin(p.rot), flip = Math.abs(Math.sin((p.t + p.ph) / 180));
        g.setTransform(dpr * c, dpr * s, -dpr * s * flip, dpr * c * flip, p.x * dpr, p.y * dpr);
        g.fillRect(-p.w / 2, -p.h / 2, p.w, p.h);
      }
    }
    g.globalAlpha = 1;
    if (parts.length) requestAnimationFrame(frame);
    else { running = false; g.setTransform(1, 0, 0, 1, 0, 0); g.clearRect(0, 0, cv.width, cv.height); }
  }

  var FX = {
    /** 上から降る紙ふぶき（画面全体）。n：数、spread：降りはじめをばらす時間（ms）、fill：最初から画面の上から何割まで散らしておくか */
    rain: function (n, opts) {
      setup(); opts = opts || {};
      n = room(n);
      var colors = opts.colors || COLORS_OW, spread = opts.spread == null ? 900 : opts.spread;
      for (var i = 0; i < n; i++) {
        parts.push({
          kind: "paper", x: Math.random() * W, y: opts.fill ? -20 + Math.random() * H * opts.fill : -10 - Math.random() * 40,
          vx: (Math.random() - 0.5) * 0.08, vy: 0.08 + Math.random() * 0.12,
          rot: Math.random() * 6, vr: (Math.random() - 0.5) * 0.008, ph: Math.random() * 1000,
          w: 6 + Math.random() * 6, h: 4 + Math.random() * 5,
          color: colors[i % colors.length], t: -Math.random() * spread, life: (opts.life || 3200) + Math.random() * 800
        });
      }
      start();
    },
    /** 1 点から上に打ち上がる紙ふぶき */
    burst: function (x, y, n, power) {
      setup(); n = room(n); power = power || 1;
      for (var i = 0; i < n; i++) {
        var a = -Math.PI / 2 + (Math.random() - 0.5) * 2.2, sp = (0.25 + Math.random() * 0.45) * power;
        parts.push({
          kind: "paper", x: x, y: y, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp,
          rot: Math.random() * 6, vr: (Math.random() - 0.5) * 0.02, ph: Math.random() * 1000,
          w: 6 + Math.random() * 6, h: 4 + Math.random() * 5,
          color: COLORS_OW[i % COLORS_OW.length], t: 0, life: 2200 + Math.random() * 900
        });
      }
      start();
    },
    /** 花火のような粒（丸く広がってゆっくり消える）。delay：ms、colors：色の一覧（省くとオレンジ系） */
    firework: function (x, y, delay, colors) {
      setup();
      var n = room(36), col = ["#FF9A3C", "#FFC870", "#ffffff"][Math.floor(Math.random() * 3)];   // 色の一覧があるときは円に沿って順に並べる
      for (var i = 0; i < n; i++) {
        var a = (i / n) * Math.PI * 2, sp = 0.16 + Math.random() * 0.05;
        parts.push({ kind: "spark", x: x, y: y, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp, rot: 0, vr: 0, ph: 0,
          w: 2.2 + Math.random() * 1.2, h: 0, color: colors ? colors[Math.floor(i / n * colors.length)] : i % 4 === 0 ? "#ED6D00" : col, t: -(delay || 0), life: 1100 + Math.random() * 300 });
      }
      start();
    },
    /** from から to へ飛ぶ粒（この Canvas の座標） */
    fly: function (from, to, n, colors, delay) {
      setup(); n = room(n);
      for (var i = 0; i < n; i++) {
        var x = from.x + (Math.random() - 0.5) * 26, y = from.y + (Math.random() - 0.5) * 26;
        parts.push({ kind: "fly", x: x, y: y, x0: x, y0: y, x1: to.x, y1: to.y, bend: (Math.random() - 0.5) * 90, rot: 0, vr: 0, vx: 0, vy: 0, ph: 0,
          w: 2 + Math.random() * 1.8, h: 0, color: colors[i % colors.length], t: -(delay || 0) - i * 30, life: 520 });
      }
      start();
    },
    /** 画面のどこにあるか（要素の中心を、この Canvas の座標で） */
    centerOf: function (el) {
      setup();
      var r = el.getBoundingClientRect(), b = cv.getBoundingClientRect();
      return { x: r.left + r.width / 2 - b.left, y: r.top + r.height / 2 - b.top };
    },
    count: function () { return parts.length; },
    clear: function () { parts = []; }
  };
  window.FX = FX;
})();
