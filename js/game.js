/* 試合の画面：台の描画（Canvas）・フリッパーの操作・演出。進行と得点は match.js（画面に頼らない）が受け持ち、
 * ここは「起きたこと」の一覧を受け取って、見せる・鳴らすだけ。自己ベストのゲージ・大きな文字などはパズルから写したもの。 */
(function () {
  "use strict";
  var L = window.Logic, T = window.Table, P = window.Physics, BF = window.BallFX;
  var GOLD = { base: "#F2B92C", light: "#FFF0B3", dark: "#A8730A", parts: ["#FFD65A", "#F2B92C", "#FFF0B3"] };   // 金色は HC まわりだけ
  var COUNTDOWN_ALPHA = 0.6;      // 中央のカウントダウンの濃さ（顔とボールの下に描くので、遊びの邪魔をしない）
  var CONFETTI = ["#ED6D00", "#FF9A3C", "#FFC870", "#ffffff", "#8E8E96", "#ED6D00"];
  var MIN_HOLD = 90;              // 短いタップでも、フリッパーが上がりきるまでの時間（ms）

  var G = {
    canvas: null, g: null, dpr: 1, k: 1, W: 0, H: 0, m: null, st: null, members: {}, court: [], crew: [], hcM: null, balto: null,
    fx: null, clock: 0, timers: [], running: false, raf: 0, lastFrame: 0, paused: false, active: false,
    reduce: false, separate: false, onHalfEnd: null, best: { score: 0, timeline: null }, played: [], bonus: 0
  };
  function newFx() { return { particles: [], texts: [], rings: [], shocks: [], post: [0, 0, 0, 0, 0], hc: 0, lane: [0, 0, 0], target: [0, 0, 0, 0, 0], balto: [0, 0], net: 0, netBig: false, trail: [], names: {}, zoom: 0, bubble: null }; }
  function $(id) { return document.getElementById(id); }
  function esc(s) { return String(s).replace(/[&<>"]/g, function (ch) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[ch]; }); }
  G.esc = esc;
  G.nameHtml = function (m) {
    if (m.type === "player") return "<span class='num'>#" + m.number + "</span> " + esc(m.name);
    if (m.type === "crew") return "<span class='team'>" + esc(window.CREW_TEAM_NAME || "") + "</span>　" + esc(m.name);
    return esc(m.name);
  };
  G.kanaOf = function (m) { return m.kana && m.kana !== m.name ? m.kana : ""; };

  /* ---------- 準備 ---------- */
  G.init = function () {
    G.canvas = $("board"); G.g = G.canvas.getContext("2d"); G.fx = newFx();
    bindInput();
    window.addEventListener("resize", function () { G.resize(); });
  };
  G.resize = function () {
    var area = $("board-area"), scr = $("scr-game");
    if (!area.clientWidth || !scr.clientHeight) return;
    var cs = getComputedStyle(scr), used = 0;                 // 台に使える高さ＝画面 − ほかの部品
    Array.prototype.forEach.call(scr.children, function (el) {
      if (el === area || getComputedStyle(el).position === "absolute") return;
      used += el.offsetHeight;
    });
    var h = scr.clientHeight - parseFloat(cs.paddingTop) - parseFloat(cs.paddingBottom) - used - 6;   // 上下に 3px ずつあける
    var k = Math.max(0.5, Math.min((area.clientWidth - 4) / T.W, h / T.H, 1.4));
    var dpr = Math.min(window.devicePixelRatio || 1, 2.5);
    G.k = k; G.dpr = dpr; G.W = Math.round(T.W * k); G.H = Math.round(T.H * k);
    G.canvas.width = Math.round(G.W * dpr); G.canvas.height = Math.round(G.H * dpr);
    G.canvas.style.width = G.W + "px"; G.canvas.style.height = G.H + "px";
    var wrap = $("board-wrap"); wrap.style.width = G.W + "px"; wrap.style.height = G.H + "px";
    buildSprites();
  };

  /* ---------- 絵の部品（1 回だけ描いて使い回す） ---------- */
  var art = {};
  function offscreen(w, h, fn) {     // w,h は台の単位
    var s = G.k * G.dpr, c = document.createElement("canvas");
    c.width = Math.max(1, Math.ceil(w * s)); c.height = Math.max(1, Math.ceil(h * s));
    var g = c.getContext("2d"); g.scale(s, s); fn(g); c.uw = w; c.uh = h;
    return c;
  }
  function put(g, c, x, y, z) { z = z || 1; if (c) g.drawImage(c, x - c.uw * z / 2, y - c.uh * z / 2, c.uw * z, c.uh * z); }
  function roundRect(g, x, y, w, h, r) {
    g.beginPath(); g.moveTo(x + r, y); g.arcTo(x + w, y, x + w, y + h, r); g.arcTo(x + w, y + h, x, y + h, r);
    g.arcTo(x, y + h, x, y, r); g.arcTo(x, y, x + w, y, r); g.closePath();
  }
  function font(g, size) { g.font = "900 " + size + "px " + Faces.FONT; g.textAlign = "center"; g.textBaseline = "middle"; }
  function pill(g, text, x, y, size, bg, fg, line) {
    font(g, size); var w = g.measureText(text).width + size * 0.9, h = size * 1.3;
    roundRect(g, x - w / 2, y - h / 2, w, h, h / 2); g.fillStyle = bg; g.fill();
    if (line) { g.lineWidth = 1.6; g.strokeStyle = line; g.stroke(); }
    g.fillStyle = fg; g.fillText(text, x, y + size * 0.05);
  }
  function postSprite(m, pos, lit) {
    var R = T.POST_R;
    return offscreen(R * 2 + 16, R * 2 + 24, function (g) {
      var c = R + 8, cy = R + 12;
      g.fillStyle = "rgba(0,0,0,.45)"; g.beginPath(); g.ellipse(c, cy + 5, R + 2, R, 0, 0, 7); g.fill();
      Faces.draw(g, m, c, cy, R - 2.5);
      g.lineWidth = 5; g.strokeStyle = lit ? "#ED6D00" : "#D8D8DE"; g.beginPath(); g.arc(c, cy, R - 2.5, 0, 7); g.stroke();
      g.lineWidth = 1.4; g.strokeStyle = lit ? "#FFC48A" : "#77777f"; g.beginPath(); g.arc(c, cy, R - 0.6, 0, 7); g.stroke();
      if (Faces.hasPhoto(m)) pill(g, "#" + m.number, c, cy + R - 3, 16, lit ? "#ED6D00" : "#111113", "#fff", lit ? "#0B0B0C" : "#D8D8DE");
      pill(g, pos, c - R + 5, cy - R + 5, 11, "#111113", "#FFB066", "#55555c");
    });
  }
  function buildSprites() {
    art.floor = offscreen(T.W, T.H, drawFloor);
    art.ball = offscreen(T.BALL_R * 2 + 2, T.BALL_R * 2 + 2, function (g) {
      var c = T.BALL_R + 1, R = T.BALL_R, grd = g.createRadialGradient(c - 3, c - 4, 1, c, c, R);
      grd.addColorStop(0, "#FFC08A"); grd.addColorStop(1, "#E8620C");
      g.fillStyle = grd; g.beginPath(); g.arc(c, c, R, 0, 7); g.fill();
      g.strokeStyle = "#2c1204"; g.lineWidth = 1.3; g.stroke();
      g.beginPath(); g.moveTo(1, c); g.lineTo(c * 2 - 1, c); g.moveTo(c, 1); g.lineTo(c, c * 2 - 1); g.stroke();
      g.beginPath(); g.arc(c - R * 1.25, c, R * 0.95, -0.75, 0.75); g.stroke();
      g.beginPath(); g.arc(c + R * 1.25, c, R * 0.95, Math.PI - 0.75, Math.PI + 0.75); g.stroke();
    });
    BF.build(offscreen);
    if (!G.court.length) return;
    art.post = G.court.map(function (m, i) { return [postSprite(m, L.POSITIONS[i], false), postSprite(m, L.POSITIONS[i], true)]; });
    art.crew = G.crew.map(function (m) {                      // 応援レーンの写真（名前は、はずんでも読めるように別に描く）
      var R = T.CREW_R, c = R + 3;
      return [0, 1].map(function (on) {
        return offscreen(c * 2, c * 2, function (g) {
          Faces.draw(g, m, c, c, R); if (!on) { g.fillStyle = "rgba(11,11,12,.06)"; g.beginPath(); g.arc(c, c, R, 0, 7); g.fill(); }
          g.lineWidth = on ? 4 : 3; g.strokeStyle = on ? "#FF8A1F" : "#8E8E96"; g.beginPath(); g.arc(c, c, R - 0.5, 0, 7); g.stroke();
        });
      });
    });
    art.crewName = G.crew.map(function (m) {
      return [0, 1].map(function (on) {
        return offscreen(76, 20, function (g) {
          font(g, 16); font(g, Math.min(16, 16 * 68 / g.measureText(m.name).width)); g.lineJoin = "round"; g.lineWidth = 4; g.strokeStyle = "#0B0B0C"; g.strokeText(m.name, 38, 10.5);
          g.fillStyle = on ? "#FFB066" : "#F1F1F3"; g.fillText(m.name, 38, 10.5);
        });
      });
    });
    art.hc = offscreen(64, 64, function (g) {
      Faces.draw(g, G.hcM, 32, 32, T.HC.r - 2);
      var gg = g.createLinearGradient(8, 8, 56, 56);
      gg.addColorStop(0, GOLD.light); gg.addColorStop(0.35, GOLD.base); gg.addColorStop(0.65, GOLD.dark); gg.addColorStop(1, "#FFD65A");
      g.lineWidth = 5; g.strokeStyle = gg; g.beginPath(); g.arc(32, 32, T.HC.r - 1.5, 0, 7); g.stroke();
      pill(g, "HC", 32, 32 + T.HC.r - 1, 11, "#17130A", "#FFD65A", GOLD.base);
    });
    art.balto = offscreen(60, 60, function (g) {
      Faces.draw(g, G.balto, 30, 30, 23); g.lineWidth = 3; g.strokeStyle = "#ED6D00"; g.beginPath(); g.arc(30, 30, 23.5, 0, 7); g.stroke();
    });
    cdFor = 0;
  }

  /* ---------- 台（動かない所） ---------- */
  function field(g) {               // 台の内側の形
    g.beginPath(); g.moveTo(T.LEFT, T.H); g.lineTo(T.LEFT, T.ARC_Y); g.arc(T.ARC_XL, T.ARC_Y, T.ARC_R, Math.PI, Math.PI * 1.5);
    g.lineTo(T.ARC_XR, T.TOP); g.arc(T.ARC_XR, T.ARC_Y, T.ARC_R, Math.PI * 1.5, Math.PI * 2); g.lineTo(396, T.H); g.closePath();
  }
  function chevrons(g, x, y0, y1, n, w, h, a0, a1) {
    for (var i = 0; i < n; i++) {
      var f = n > 1 ? i / (n - 1) : 0, y = y0 + (y1 - y0) * f, ww = w * (1 - 0.3 * f);
      g.globalAlpha = a0 + (a1 - a0) * f;
      g.beginPath(); g.moveTo(x - ww, y + h); g.lineTo(x, y); g.lineTo(x + ww, y + h); g.stroke();
    }
    g.globalAlpha = 1;
  }
  function drawFloor(g) {
    var cx = T.CX, i;
    g.fillStyle = "#0B0B0C"; g.fillRect(0, 0, T.W, T.H);
    g.save(); field(g); g.clip();
    var bg = g.createLinearGradient(0, 0, 0, T.H);
    bg.addColorStop(0, "#2A211A"); bg.addColorStop(0.5, "#231C17"); bg.addColorStop(1, "#1A1613");
    g.fillStyle = bg; g.fillRect(0, 0, T.W, T.H);
    for (i = 0; i < 18; i++) {                                 // 木目（板の継ぎ目と、板ごとのわずかな濃淡）
      g.fillStyle = "rgba(237,140,60," + (0.018 + 0.03 * ((i * 7) % 5) / 5) + ")"; g.fillRect(i * 23, 0, 23, T.H);
      g.fillStyle = "rgba(0,0,0,.28)"; g.fillRect(i * 23, 0, 0.9, T.H);
      for (var j = 0; j < 6; j++) g.fillRect(i * 23, ((i * 71) % 130) + j * 130, 23, 0.8);
    }
    // ベースラインの外＝応援席
    var base = 92, ft = T.targets[0].y, pw = 68;               // ベースライン・フリースローライン（的の並び）・ペイントエリアの幅の半分
    g.fillStyle = "rgba(8,8,9,.62)"; g.fillRect(0, 0, T.W, base);
    // ペイントエリア・フリースローライン・3P ライン・センターサークル
    g.fillStyle = "rgba(237,109,0,.17)"; g.fillRect(cx - pw, base, pw * 2, ft - base);
    g.lineWidth = 2.8; g.strokeStyle = "rgba(255,255,255,.62)";
    g.beginPath(); g.moveTo(T.LEFT, base); g.lineTo(T.RIGHT, base); g.stroke();
    g.strokeRect(cx - pw, base, pw * 2, ft - base);
    g.beginPath(); g.arc(cx, T.GOAL.y, 62, 0.12, Math.PI - 0.12); g.stroke();      // ゴール下の半円
    g.beginPath(); g.arc(cx, ft, pw, 0, Math.PI); g.stroke();
    g.setLineDash([7, 7]); g.beginPath(); g.arc(cx, ft, pw, Math.PI, Math.PI * 2); g.stroke(); g.setLineDash([]);
    g.beginPath(); g.moveTo(60, base); g.lineTo(60, 262); g.ellipse(cx, 262, 126, 312, 0, Math.PI, 0, true); g.lineTo(312, base); g.stroke();
    g.beginPath(); g.arc(cx, T.H + 4, 72, Math.PI, 0); g.stroke();
    // 3P レーン
    var th = T.THREE;
    [T.LEFT + 1, 313].forEach(function (x) {
      var gr = g.createLinearGradient(0, th.y0, 0, th.y1);
      gr.addColorStop(0, "rgba(237,109,0,0)"); gr.addColorStop(1, "rgba(237,109,0,.34)");
      g.fillStyle = gr; g.fillRect(x, th.y0, 52, th.y1 - th.y0);
    });
    g.lineWidth = 4.5; g.lineCap = "round"; g.lineJoin = "round"; g.strokeStyle = "#FF9A3C";
    [33, 339].forEach(function (x) { chevrons(g, x, th.gate - 32, th.y0 + 16, 5, 13, 9, 0.75, 0.16); });
    font(g, 20); g.fillStyle = "#FFB066"; g.fillText("3P", 33, th.gate - 7); g.fillText("3P", 339, th.gate - 7);
    // DUNK のランプ
    var ry = T.RAMP.y, top = T.GOAL.y + T.GOAL.net;
    var rg = g.createLinearGradient(0, ry + 10, 0, top);
    rg.addColorStop(0, "rgba(237,109,0,.75)"); rg.addColorStop(1, "rgba(237,109,0,.12)");
    g.fillStyle = rg; g.beginPath(); g.moveTo(cx - 19, ry + 14); g.lineTo(cx + 19, ry + 14); g.lineTo(cx + 12, top); g.lineTo(cx - 12, top); g.closePath(); g.fill();
    g.lineWidth = 1.8; g.strokeStyle = "rgba(255,176,102,.8)"; g.stroke();
    g.lineWidth = 4.5; g.strokeStyle = "#fff"; chevrons(g, cx, ry - 8, ry - 66, 4, 12, 9, 0.85, 0.35);
    pill(g, "DUNK", cx, ry + 26, 14, "#ED6D00", "#fff");
    // バルトの持ち場・ランチャーの通り道
    g.fillStyle = "rgba(0,0,0,.4)"; g.fillRect(T.RIGHT, 120, 30, T.H);
    var gd = T.GUIDE, fl = T.flippers;
    [0, 1].forEach(function (s) {
      var wall = s ? T.RIGHT : T.LEFT, gx = s ? 372 - gd.x : gd.x, fx = fl[s].x;
      g.fillStyle = "rgba(0,0,0,.42)"; g.beginPath();
      g.moveTo(wall, gd.y); g.lineTo(gx, gd.y); g.lineTo(fx, fl[s].y); g.lineTo(fx, T.H); g.lineTo(wall, T.H); g.fill();
    });
    g.lineWidth = 2.5; g.strokeStyle = "rgba(255,154,60,.55)"; chevrons(g, T.LANE.x, T.LANE.y - 60, 170, 7, 7, 6, 0.6, 0.6);
    g.restore();
    // 壁
    T.walls.forEach(function (w) {
      if (w.kind === "floor" || w.y2 > T.H + 1 && w.kind === "wall") return;
      var col = { gate: "#8E8E96", lane: "#C9C9D0", guide: "#ED6D00", divider: "#8E8E96", arc: null }[w.kind];
      if (!col) return;
      g.lineCap = "round"; g.lineWidth = w.r * 2 + 2; g.strokeStyle = "rgba(0,0,0,.7)";
      g.beginPath(); g.moveTo(w.x1, w.y1 + 1.5); g.lineTo(w.x2, w.y2 + 1.5); g.stroke();
      g.lineWidth = w.r * 2; g.strokeStyle = col; if (w.kind === "gate") g.setLineDash([5, 5]);
      g.beginPath(); g.moveTo(w.x1, w.y1); g.lineTo(w.x2, w.y2); g.stroke(); g.setLineDash([]);
    });
    g.lineWidth = 4; g.strokeStyle = "#ED6D00"; field(g); g.stroke();
    // バックボード
    var bd = T.GOAL.board;
    g.fillStyle = "rgba(0,0,0,.45)"; roundRect(g, cx - bd.w / 2 + 2, bd.y + 5, bd.w, bd.h, 6); g.fill();
    g.fillStyle = "#EDEDEF"; g.strokeStyle = "#0B0B0C"; g.lineWidth = 2; roundRect(g, cx - bd.w / 2, bd.y, bd.w, bd.h, 6); g.fill(); g.stroke();
    g.strokeStyle = "#ED6D00"; g.lineWidth = 3; roundRect(g, cx - bd.w / 2 + 4, bd.y + 4, bd.w - 8, bd.h - 8, 3); g.stroke();
    g.strokeRect(cx - 21, bd.y + 14, 42, bd.h - 19);
    g.fillStyle = "#55555c"; g.fillRect(cx - 8, bd.y + bd.h - 3, 16, T.GOAL.y - bd.y - bd.h + 1);   // リングの付け根
    [T.BOARD_PEG, T.PEG].forEach(function (p) {
      g.fillStyle = "#ED6D00"; g.beginPath(); g.arc(cx, p.y, p.r, 0, 7); g.fill(); g.lineWidth = 1.5; g.strokeStyle = "#0B0B0C"; g.stroke();
      g.fillStyle = "#FFD0A0"; g.beginPath(); g.arc(cx - p.r * 0.3, p.y - p.r * 0.3, p.r * 0.35, 0, 7); g.fill();
    });
  }

  /* ---------- 試合の開始・ハーフ ---------- */
  /** o：{ court（5 人・ポジション順）, crew, hc, balto, best, bestTimeline, reduce, separate, seed } */
  G.start = function (o) {
    G.reduce = BF.reduce = !!o.reduce; G.separate = !!o.separate;
    G.court = o.court.slice(); G.crew = o.crew.slice(); G.hcM = o.hc; G.balto = o.balto;
    G.played = o.court.slice(); G.members = {}; o.court.concat(o.crew).forEach(function (m) { G.members[m.id] = m; });
    G.m = Match.create({ lineup: G.court.map(id), crew: G.crew.map(id), seed: o.seed });
    G.st = { cue: { stage: 0, plus: 0 }, cueHold: 0, buzzer: false }; G.bonus = 0;
    G.best = { score: o.best || 0, timeline: o.bestTimeline || null };
    G.fx = newFx(); G.timers = []; G.paused = false; bt = null; mvpKey = ""; hcShown = null;
    G.resize(); resetRace(); resetHc(); G.updateHud();
  };
  function id(m) { return m.id; }
  G.applySubs = function (subs) {
    subs.forEach(function (s) { G.court[s.slot] = s.in; G.members[s.in.id] = s.in; G.played.push(s.in); });
    G.m.nextHalf(G.court.map(id)); buildSprites();
  };
  G.startHalf = function (half) {
    G.resize(); G.active = true; G.paused = false; G.fx = newFx(); BF.reset(); clearPress();
    G.m.startHalf(half); G.st.cueHold = G.clock + 1200; guide(half === 1);
    bigText(half === 1 ? "ティップオフ！" : "後半スタート！", "start", { ms: 1200, top: 45 });
    Sound.play("whistle"); G.updateHud(); updateMvp(); loop.start();
  };
  G.score = function () { return G.m ? G.m.score.score : 0; };
  G.addScore = function (n) { G.m.score.score += n; G.updateHud(); };
  G.stop = function () { loop.stop(); G.active = false; clearPress(); clearBig(); guide(false); };
  G.pause = function () { if (!G.active || G.paused || G.m.phase === "done") return false; G.paused = true; clearPress(); return true; };
  G.resume = function () { G.paused = false; G.lastFrame = performance.now(); };

  function after(ms, fn) { G.timers.push({ at: G.clock + ms, fn: fn }); }
  function runTimers() {
    var due = G.timers.filter(function (t) { return t.at <= G.clock; });
    if (!due.length) return;
    G.timers = G.timers.filter(function (t) { return t.at > G.clock; });
    due.forEach(function (t) { t.fn(); });
  }
  var loop = {
    start: function () { if (G.running) return; G.running = true; G.lastFrame = performance.now(); G.raf = requestAnimationFrame(frame); },
    stop: function () { G.running = false; cancelAnimationFrame(G.raf); }
  };
  function frame(now) {
    if (!G.running) return;
    if (G.perf) G.perf.push(now - G.lastFrame);            // 確かめ用：フレームの間隔
    var dt = Math.max(0, Math.min(50, now - G.lastFrame)); G.lastFrame = now;
    var w0 = G.perf ? performance.now() : 0;
    try {
      if (!G.paused) update(dt);
      var w1 = G.perf ? performance.now() : 0;
      draw(now);
      if (G.perf) { G.perfUpdate.push(w1 - w0); G.perfDraw.push(performance.now() - w1); }
    } catch (e) { if (!G.errLogged) { G.errLogged = true; console.error(e); } }   // 演出で例外が出ても試合は止めない
    G.raf = requestAnimationFrame(frame);
  }

  /* ---------- 操作 ---------- */
  var press = {}, tail = { L: 0, R: 0 };    // press：いま押しているもの（指・キー）→ { side, at }、tail：離しても上げておく時刻
  function clearPress() { press = {}; tail = { L: 0, R: 0 }; if (G.m) { G.m.input.left = G.m.input.right = G.m.input.launch = false; } }
  function pressDown(key, side) {
    if (!G.active || G.paused || press[key]) return;
    press[key] = { side: G.separate ? side : "B", at: performance.now() };
    applyInput();
  }
  function pressUp(key) {
    var p = press[key]; if (!p) return;
    delete press[key];
    ["L", "R"].forEach(function (s) { if (p.side === "B" || p.side === s) tail[s] = Math.max(tail[s], p.at + MIN_HOLD); });
    applyInput();
  }
  function applyInput() {
    var inp = G.m.input, now = performance.now(), keys = Object.keys(press);
    function on(s) { return now < tail[s] || keys.some(function (k) { return press[k].side === "B" || press[k].side === s; }); }
    inp.left = on("L"); inp.right = on("R");
    inp.launch = keys.length > 0 || now < Math.max(tail.L, tail.R);
  }
  var KEYS = { ShiftLeft: "L", ArrowLeft: "L", KeyZ: "L", ShiftRight: "R", ArrowRight: "R", Slash: "R", Space: "B", ArrowDown: "B", ArrowUp: "B", Enter: "B" };
  function bindInput() {
    var scr = $("scr-game");
    scr.addEventListener("pointerdown", function (e) {
      Sound.unlock();
      if (e.target.closest("button")) return;
      e.preventDefault();
      var r = scr.getBoundingClientRect();
      pressDown("p" + e.pointerId, e.clientX < r.left + r.width / 2 ? "L" : "R");
    });
    ["pointerup", "pointercancel"].forEach(function (t) { window.addEventListener(t, function (e) { pressUp("p" + e.pointerId); }); });
    window.addEventListener("keydown", function (e) {
      if (!KEYS[e.code] || !G.active || G.paused || !scr.classList.contains("active")) return;
      e.preventDefault(); if (e.repeat) return;
      if (KEYS[e.code] === "B") { press["k" + e.code] || (press["k" + e.code] = { side: "B", at: performance.now() }); applyInput(); }
      else pressDown("k" + e.code, KEYS[e.code]);
    });
    window.addEventListener("keyup", function (e) { if (KEYS[e.code]) pressUp("k" + e.code); });
    window.addEventListener("blur", function () { if (G.m) clearPress(); });
  }

  /* ---------- 毎コマ ---------- */
  function decay(a, dt) { for (var i = 0; i < a.length; i++) a[i] = Math.max(0, a[i] - dt); }
  function update(dt) {
    var fx = G.fx, m = G.m;
    G.clock += dt; runTimers(); applyInput();
    m.update(dt).forEach(onEvent);
    hint(!!(G.active && m.lane && !m.lane.auto && !m.lane.charging));
    if (guideOn && !m.frozen) guide(false);                 // 打ち出した
    if (G.active) { checkBestCue(); checkHc(); G.updateHud(dt); }
    [fx.post, fx.lane, fx.target, fx.balto].forEach(function (a) { decay(a, dt); });
    fx.hc = Math.max(0, fx.hc - dt); fx.net = Math.max(0, fx.net - dt); fx.zoom = Math.max(0, fx.zoom - dt);
    Object.keys(fx.names).forEach(function (k) { var q = fx.names[k]; q.t += dt; if (q.t >= q.life) delete fx.names[k]; });
    fx.particles = fx.particles.filter(function (p) {
      p.t += dt; if (p.spark) { p.vx *= 0.97; p.vy = p.vy * 0.97 + 0.00025 * dt; } else p.vy += 0.0007 * dt;
      p.x += p.vx * dt; p.y += p.vy * dt; p.rot += p.vr * dt; return p.t < p.life;
    });
    ["texts", "rings", "shocks"].forEach(function (k) { fx[k] = fx[k].filter(function (t) { t.t += dt; return t.t < t.life; }); });
    if (fx.bubble && (fx.bubble.t += dt) >= fx.bubble.life) fx.bubble = null;
    BF.reduce = G.reduce; BF.update(dt, m.world.balls, m.streak.stage);
    // ボールの軌跡（速いときとブースト中。連続の光の尾・炎・虹が付いているときは出さない）
    if (!G.reduce && m.streak.stage < 2) m.active().forEach(function (b) {
      if (Math.hypot(b.vx, b.vy) > 430 || b.fly) fx.trail.push({ x: b.x, y: b.y, t: 0, gold: m.score.boost > 0 });
    });
    fx.trail = fx.trail.filter(function (q) { q.t += dt; return q.t < 170; });
  }

  /* ---------- 起きたこと → 見せる・鳴らす ---------- */
  function onEvent(e) {
    var fx = G.fx, s = G.m.score, p;
    switch (e.t) {
      case "launch": Sound.play("launch", e.power); vibrate(12); break;
      case "flip": Sound.play("flipper"); break;
      case "bump": if (e.v > 140) Sound.play(e.what === "rim" || e.what === "board" ? "rimtap" : e.what === "flipper" ? "bat" : "wall", Math.min(1, e.v / 700)); break;
      case "post":
        p = T.posts[e.slot]; fx.post[e.slot] = POST_MS;
        hitFx(p.x, p.y);
        var sd = e.slot === 4 ? -1 : (p.x < T.CX) === (e.slot >= 2) ? 1 : -1;    // 得点の数字は、名前とぶつからない側へ（SF・PF は内、PG・SG は外、C は左）
        floatText("+" + e.pts.toLocaleString(), p.x + sd * (T.POST_R + 24), p.y - 14, e.pts >= 300 ? 23 : 19, s.cheer > 0 ? "#FFE2B8" : "#fff");
        Sound.play("post", s.pass); vibrate(8);
        callPost(G.members[e.id], e.slot); updateMvp();
        if (e.five) {
          bigText("ALL FIVE!", "t2", { sub: "全員にパス！ +" + e.five.toLocaleString(), pr: 3, ms: 1300 }); Sound.play("allfive"); vibrate(30);
          T.posts.forEach(function (q) { ring(q.x, q.y, T.POST_R, 66, "255,200,112", 680, 7); }); confetti(T.CX, 330, 40, 1.5);
        }
        break;
      case "shoot": Sound.play("swish"); vibrate(15); if (e.kind === "dunk") Sound.play("riserup"); break;
      case "shot": shotFx(e); updateMvp(); break;
      case "target":
        fx.target[e.i] = 320; p = T.targets[e.i]; sparks(p.x, p.y, 6, 0.9); floatText("+" + e.pts.toLocaleString(), p.x, p.y - 18, 15, "#FFC870");
        Sound.play("target", s.targets.filter(Boolean).length); break;
      case "fast": bigText("FAST BREAK!", "t3", { sub: "速攻！ ボールが 3 個に", pr: 4, ms: 1500 }); Sound.play("fastbreak"); vibrate([30, 40, 30]); rain(50); break;
      case "lane":
        fx.lane[e.i] = POST_MS; p = T.lanes[e.i]; ring(p.px, p.py, T.CREW_R, 26, "255,154,60", 480, 6); sparks(p.x, 92, 8, 0.6);   // 火花は顔にかからないよう、写真の下で
        Sound.play("lane", s.lanes.filter(Boolean).length); callCrew(G.members[e.id], e); break;
      case "cheer": bigText("CHEER TIME!", "t2", { sub: "10 秒間、選手ポストの得点 2 倍", pr: 4, ms: 1500 }); Sound.play("great", 1.6); rain(50); break;
      case "hc":
        fx.hc = 320; ring(T.HC.x, T.HC.y, T.HC.r, 34, "242,185,44", 460); goldSparks(T.HC, 14, 1.3); floatText("+" + e.pts.toLocaleString(), T.HC.x + 40, T.HC.y - 22, 19, "#FFD65A");
        Sound.play("hcpick"); vibrate(15); bumpHc();
        if (!G.reduce && window.FX) FX.fly(toScreen(T.HC), FX.centerOf($("hc-badge")), 5, GOLD.parts);
        callHc(); if (e.up) hcPending = e.up;
        break;
      case "boost": bigText("ブースト！", "fever", { sub: "得点" + boostText() + "・時計ストップ", pr: 4, ms: 1500 }); Sound.play("fever"); vibrate([20, 30, 20, 30, 40]); rain(60); confetti(T.CX, 300, 50, 1.6); break;
      case "end": if (e.what === "fast") Sound.play("squeak"); break;
      case "bench": sparks(e.x, e.y, 8, 0.8); break;
      case "balto":
        fx.balto[e.side] = 700; p = T.BALTO[e.side]; ring(p.x, p.y, 24, 40, "255,154,60", 520); sparks(p.x, p.y, 12, 1.2);
        bigText("バルト、ナイスセーブ！", "normal", { pr: 2, ms: 1200, size: 27, sub: e.left ? "このハーフはあと " + e.left + " 回" : null }); Sound.play("balto"); vibrate(25); break;
      case "drain": if (!e.last) Sound.play("drop"); break;
      case "retry": bigText("やり直し！", "normal", { sub: "時計は止まっています", pr: 2, ms: 1000 }); Sound.play("retry"); break;
      case "turnover": bigText("ターンオーバー", "off", { sub: "パス回しは数え直し", pr: 2, ms: 1200 }); Sound.play("turnover"); break;
      case "streakup": streakUp(e); break;
      case "streakend": BF.end(e.x, e.y, e.stage); if (e.stage > 1) Sound.play("streakend"); break;
      case "timeup": timeUp(e); break;
      case "halfend": halfEnd(e); break;
    }
  }
  /** 選手に当たったときの輪と火花。炎・虹のボールなら、その色で */
  function hitFx(x, y) {
    var c = BF.hitColors(G.m.streak.stage);
    if (!c) { ring(x, y, T.POST_R, 52, "255,140,40", 480, 9); ring(x, y, T.POST_R - 2, 26, "255,190,110", 340, 5); sparks(x, y, 10, 1.3); return; }
    colorRings(x, y, T.POST_R, 52, c.rings, 500); spark(x, y, 12, 1.4, c.sparks);
  }
  /** 色ちがいの輪を重ねて広げる（内側ほど小さい） */
  function colorRings(x, y, r, grow, cols, life) { cols.forEach(function (c, i) { ring(x, y, r - i, grow * (1 - 0.13 * i), c, life, cols.length > 3 ? 5 : 7); }); }
  /** 連続の段階が上がった：輪・音・小さめの掛け声。ほかの大きな文字やカウントダウンが出ているときは、ボールの近くの吹き出しにする */
  function streakUp(e) {
    var c = BF.hitColors(e.stage), busy = $("fx-layer").querySelector(".big-text, .cutin") || hcPending || performance.now() < (G.recordUntil || 0) || countNow() || G.m.phase !== "play";
    colorRings(e.x, e.y, T.BALL_R, 60, c ? c.rings : ["255,140,40", "255,190,120"], 620);
    Sound.play("streakup", e.stage); vibrate(10 * e.stage);
    if (!busy) return bigText(e.call, "streak bt-s" + e.stage, { pr: 1, ms: 1050, size: e.stage === 4 ? 30 : 26, top: 51 });
    var y = e.y < 330 ? e.y + 46 : e.y - 44;
    G.fx.bubble = { text: e.call, stage: e.stage, x: Math.max(74, Math.min(T.RIGHT - 74, e.x)), y: Math.max(110, Math.min(590, y)), t: 0, life: 1000 };
  }
  var STREAK_COL = [null, null, "#FF9A3C", "#FF5A24", "#fff"];
  function drawBubble(g) {
    var b = G.fx.bubble; if (!b) return;
    var z = G.reduce ? 1 : 0.7 + 0.3 * Math.min(1, b.t / 140);
    g.save(); g.globalAlpha = Math.min(1, b.t / 80 + 0.2, (b.life - b.t) / 250); g.translate(b.x, b.y - (G.reduce ? 0 : 8 * b.t / b.life)); g.scale(z, z);
    pill(g, b.text, 0, 0, 16, "rgba(11,11,12,.9)", b.stage === 4 ? rainbowPaint(g, 62) : STREAK_COL[b.stage], b.stage === 4 ? rainbowPaint(g, 70) : STREAK_COL[b.stage]);
    g.restore();
  }
  function rainbowPaint(g, w) { var q = g.createLinearGradient(-w, 0, w, 0); ["#FF6A60", "#FFB052", "#F4F06A", "#5CE584", "#5CB8FF", "#C48AFF"].forEach(function (c, i) { q.addColorStop(i / 5, c); }); return q; }
  function shotFx(e) {
    var fx = G.fx, x = T.GOAL.x, y = T.GOAL.y, a = e.assist == null ? null : G.court[e.assist], dunk = e.kind === "dunk";
    var sub = "+" + e.pts.toLocaleString() + (a ? "　アシスト #" + a.number + " " + a.name : "");
    fx.net = 700; fx.netBig = dunk;
    if (e.kind !== "two" && !G.reduce) fx.zoom = ZOOM_MS;
    ring(x, y, 30, dunk ? 110 : 66, "255,154,60", 560); sparks(x, y + 8, dunk ? 30 : 18, 1.7); confetti(x, y, dunk ? 56 : 30, 1.6);
    if (e.buzzer) { G.st.buzzer = true; bigText("ブザービーター！", "dunk", { sub: sub, pr: 5, ms: 1700 }); Sound.play("amazing", 1.4); rain(90); }
    else bigText(L.SHOT_NAMES[e.kind], dunk ? "dunk" : "t2", { sub: sub, pr: dunk ? 4 : 3, ms: dunk ? 1600 : 1300, size: dunk ? 66 : 50, top: 46 });
    if (dunk) {
      Sound.play("dunk"); vibrate([40, 40, 60]); if (!G.reduce) fx.shocks.push({ x: x, y: y, t: 0, life: 750 });
      rain(70);
    } else { Sound.play("score"); vibrate(30); }
  }
  function timeUp(e) {
    Sound.play(e.half === 1 ? "whistle" : "buzzer");   // 押している指はそのまま（フリッパーは最後まで動く）
    if (e.balls) raceCue("時間切れ！ ラストプレー あと 3 秒", "strong", 2400);
  }
  function halfEnd(e) {
    G.updateHud();
    bigText(e.half === 1 ? "ハーフタイム" : "タイムアップ", "end", { sub: e.half === 1 ? "前半終了" : "試合終了", pr: 9, ms: 1700, top: 45 });
    G.active = false;
    setTimeout(function () { if (G.onHalfEnd && G.m && G.m.phase === "done") { loop.stop(); G.onHalfEnd(e.half); } }, 1500);
  }

  /* ---------- 演出の部品 ---------- */
  function toScreen(p) { var c = FX.centerOf(G.canvas); return { x: c.x + (p.x - T.W / 2) * G.k, y: c.y + (p.y - T.H / 2) * G.k }; }
  function rain(n) { if (window.FX && !G.reduce) FX.rain(n, { spread: 500, life: 2200, fill: 0.35 }); }
  function room(n) { return Math.max(0, Math.min(G.reduce ? Math.ceil(n / 5) : n, L.FX_PARTICLE_BUDGET - G.fx.particles.length)); }
  function ring(x, y, r, grow, color, life, w) { if (G.reduce) { grow *= 0.4; w = Math.min(w || 5, 5); } G.fx.rings.push({ x: x, y: y, r: r, grow: grow, color: color, t: 0, life: life, w: w || 5 }); }
  function spark(x, y, n, power, colors) {
    for (var i = room(n); i > 0; i--) {
      var a = Math.random() * 6.283, sp = (0.06 + Math.random() * 0.2) * power;
      G.fx.particles.push({ spark: true, x: x, y: y, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp, rot: 0, vr: 0, w: 1.6 + Math.random() * 2, h: 0, color: colors[i % colors.length], t: 0, life: 360 + Math.random() * 320 });
    }
  }
  function sparks(x, y, n, power) { spark(x, y, n, power, ["#FFC870", "#fff", "#FF9A3C"]); }
  function goldSparks(q, n, power) { spark(q.x, q.y, n, power, GOLD.parts); }
  function confetti(x, y, n, power) {
    for (var i = room(n); i > 0; i--) {
      var a = Math.random() * 6.283, sp = (0.08 + Math.random() * 0.25) * power;
      G.fx.particles.push({ x: x, y: y, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp - 0.18 * power, rot: Math.random() * 6, vr: (Math.random() - 0.5) * 0.02,
        w: 4 + Math.random() * 5, h: 3 + Math.random() * 3, color: CONFETTI[i % CONFETTI.length], t: 0, life: 700 + Math.random() * 500 });
    }
  }
  function floatText(text, x, y, size, color) {
    G.fx.texts.push({ text: text, x: Math.max(28, Math.min(T.W - 42, x)), y: Math.max(14, y), size: size, color: color, t: 0, life: 750 });
    if (G.fx.texts.length > 14) G.fx.texts.shift();
  }
  function vibrate(pattern) {
    var ua = navigator.userActivation;
    if (ua && !ua.hasBeenActive) return;
    if (G.vibrate && navigator.vibrate) { try { navigator.vibrate(pattern); } catch (e) { /* */ } }
  }
  /**
   * 台の上に大きく出る文字（DOM・拡大とフェードのみで点滅なし）。同時に出るのは 1 つだけ。
   * opts.pr：優先度（いま出ている文字より低ければ出さない）、sub：下の小さな文字、top：高さ（%）
   */
  var bt = null;
  var BT_SIZE = { t1: 36, t2: 44, t3: 46, dunk: 50, fever: 44, end: 60, start: 40, normal: 32, off: 32, record: 50, hc: 40 };
  function clearBig() { bt = null; $("fx-layer").innerHTML = ""; G.hcUntil = 0; }
  function bigText(text, kind, opts) {
    opts = opts || {};
    var now = performance.now(), pr = opts.pr || 6;
    if (bt && now < bt.until && pr < bt.pr) return;
    var layer = $("fx-layer"); layer.querySelectorAll(".big-text, .cutin").forEach(function (o) { o.remove(); });
    var el = document.createElement("div"); el.className = "big-text bt-" + kind;
    var main = document.createElement("span"); main.className = "bt-main"; main.textContent = text; el.appendChild(main);
    var wide = /^[\x20-\x7e]+$/.test(text) ? 0.68 : 1.03;
    el.style.fontSize = Math.round(Math.min(opts.size || BT_SIZE[kind] || 34, G.W * 0.94 / (text.length * wide))) + "px";
    el.style.top = (opts.top || 46) + "%"; el.style.animationDuration = (opts.ms || 1500) + "ms";
    if (opts.sub) { var sb = document.createElement("small"); sb.className = "bt-sub"; sb.textContent = opts.sub; el.appendChild(sb); }
    layer.appendChild(el);
    bt = { pr: pr, until: now + (opts.ms || 1500) * 0.75 };
    setTimeout(function () { el.remove(); }, opts.ms || 1500);
  }
  G.bigText = bigText;
  var hintOn = null;
  function hint(on) { if (on !== hintOn) { hintOn = on; $("launch-hint").hidden = !on; } }

  /* ---------- 描画 ---------- */
  var POST_MS = 420, ZOOM_MS = 900;
  /** 当たったときのはずみ：ぐっと大きくなり、少し行きすぎて戻る（t は残り時間） */
  function postScale(t) {
    if (t <= 0) return 1;
    var q = 1 - t / POST_MS;
    return 1 + (G.reduce ? 0.05 * Math.sin(q * Math.PI) : 0.72 * Math.exp(-3.2 * q) * Math.sin(Math.min(1, q * 5) * Math.PI / 2) * Math.cos(q * 6.5) * (1 - q));
  }
  /** DUNK・3P：ゴールへ少し寄って戻る（最大 1.07 倍） */
  function zoomNow() { var q = 1 - G.fx.zoom / ZOOM_MS; return G.fx.zoom > 0 && !G.reduce ? 1 + 0.07 * Math.pow(Math.sin(q * Math.PI), 2) : 1; }
  function draw(now) {
    var g = G.g, m = G.m, s = m && m.score, fx = G.fx, z = G.k * G.dpr, i;
    if (!m || !art.floor) return;
    var zm = zoomNow(); G.zoomNow = zm;
    g.setTransform(z * zm, 0, 0, z * zm, T.GOAL.x * (1 - zm) * z, T.GOAL.y * (1 - zm) * z);
    g.drawImage(art.floor, 0, 0, T.W, T.H);
    drawCountdown(g);
    // 応援レーン
    T.lanes.forEach(function (ln, i) {
      var on = s.lanes[i] || s.cheer > 0, k = on || fx.lane[i] > 0 ? 1 : 0, w = T.LANE_W / 2 - 4;
      if (k) { g.fillStyle = "rgba(237,109,0,.35)"; g.fillRect(ln.x - w, 48, w * 2, 40); }
      put(g, art.crew[i][k], ln.px, ln.py, 1 + (postScale(fx.lane[i]) - 1) * 0.7);
      put(g, art.crewName[i][k], ln.x, ln.py + T.CREW_R + 11);
    });
    // V・I・K・E・S の的
    T.targets.forEach(function (t, i) {
      var down = s.targets[i], b = fx.target[i] / 320;
      g.save(); g.translate(t.x, t.y);
      if (down) { g.scale(1, G.reduce ? 0.72 : 0.72 + 0.28 * b); }
      roundRect(g, -t.half - 2, -12, t.half * 2 + 4, 24, 4);
      g.fillStyle = down ? "#2A1A0C" : "#F1F1F3"; g.fill(); g.lineWidth = 2; g.strokeStyle = down ? "#ED6D00" : "#0B0B0C"; g.stroke();
      font(g, 19); g.fillStyle = down ? "#FF9A3C" : "#111113"; g.fillText(L.VIKES[i], 0, 1); g.restore();
    });
    // バルト
    T.BALTO.forEach(function (b, i) {
      var k = fx.balto[i] / 700, left = m.baltoLeft;
      g.globalAlpha = left > 0 || k > 0 ? 1 : 0.35;
      put(g, art.balto, b.x + (G.reduce ? 0 : (i ? -1 : 1) * Math.sin(k * Math.PI) * 14), b.y - (G.reduce ? 0 : Math.sin(k * Math.PI) * 22), 1 + 0.35 * Math.sin(k * Math.PI));
      g.globalAlpha = 1;
      for (var n = 0; n < L.P.BALTO_PER_HALF; n++) { g.fillStyle = n < left ? "#FF9A3C" : "#4a4a50"; g.beginPath(); g.arc(b.x - 5 + n * 10, b.y + 33, 3.4, 0, 7); g.fill(); }
    });
    // 選手ポスト
    var lead = leader();
    T.posts.forEach(function (p, i) {
      if (s.cheer > 0) { g.strokeStyle = "rgba(255,200,112,.75)"; g.lineWidth = 4; g.beginPath(); g.arc(p.x, p.y, T.POST_R + 5, 0, 7); g.stroke(); }
      put(g, art.post[i][s.five[i] ? 1 : 0], p.x, p.y, postScale(fx.post[i]));
      if (lead && lead === s.lineup[i] && !((i === 2 || i === 3) && fx.names["p" + i])) crown(g, p.x, p.y - T.POST_R - 6);
    });
    put(g, art.hc, T.HC.x, T.HC.y, 1 + 0.2 * Math.sin(fx.hc / 320 * Math.PI));
    drawFlippers(g); drawLauncher(g, m);
    fx.rings.forEach(function (r) {
      var k = r.t / r.life; g.strokeStyle = "rgba(" + r.color + "," + 0.9 * (1 - k) + ")"; g.lineWidth = r.w * (1 - k) + 0.5;
      g.beginPath(); g.arc(r.x, r.y, r.r + r.grow * (1 - Math.pow(1 - k, 2)), 0, 7); g.stroke();
    });
    fx.shocks.forEach(function (k0) {
      var k = k0.t / k0.life, r = 26 + 320 * (1 - Math.pow(1 - k, 2)); g.strokeStyle = "rgba(255,154,60," + 0.8 * (1 - k) + ")"; g.lineWidth = 11 * (1 - k) + 1;
      g.beginPath(); g.ellipse(k0.x, k0.y, r, r * 0.6, 0, 0, 7); g.stroke();
    });
    // ボール（ゴールの中の球は、ネットより奥・リングより下に）
    fx.trail.forEach(function (q) { var a = 1 - q.t / 170; g.fillStyle = "rgba(" + (q.gold ? "255,200,112," : "237,109,0,") + 0.32 * a + ")"; g.beginPath(); g.arc(q.x, q.y, T.BALL_R * (0.35 + 0.5 * a), 0, 7); g.fill(); });
    BF.drawTrails(g);
    var balls = m.world.balls;
    for (i = 0; i < balls.length; i++) if (balls[i].fly && balls[i].fly.kind === "net") drawBall(g, balls[i]);
    drawGoal(g, now);
    for (i = 0; i < balls.length; i++) if (!(balls[i].fly && balls[i].fly.kind === "net")) drawBall(g, balls[i]);
    BF.drawFront(g);
    // 粒・得点の数字
    for (i = 0; i < fx.particles.length; i++) {
      var p = fx.particles[i]; g.globalAlpha = Math.max(0, Math.min(1, (p.life - p.t) / 260)); g.fillStyle = p.color;
      if (p.spark) { g.beginPath(); g.arc(p.x, p.y, p.w, 0, 7); g.fill(); }
      else { g.save(); g.translate(p.x, p.y); g.rotate(p.rot); g.fillRect(-p.w / 2, -p.h / 2, p.w, p.h); g.restore(); }
    }
    g.globalAlpha = 1; g.lineJoin = "round";
    fx.texts.forEach(function (t) {
      var k = t.t / t.life, y = t.y - k * 20; g.globalAlpha = k < 0.65 ? 1 : 1 - (k - 0.65) / 0.35;
      font(g, t.size); g.lineWidth = t.size * 0.26; g.strokeStyle = "#000"; g.strokeText(t.text, t.x, y); g.fillStyle = t.color; g.fillText(t.text, t.x, y);
    });
    g.globalAlpha = 1;
    drawNames(g); drawBubble(g);
  }
  function drawBall(g, b) {
    var z = 1 + 0.45 * (b.lift || 0), d = 3 + 12 * (b.lift || 0);
    g.fillStyle = "rgba(0,0,0,.4)"; g.beginPath(); g.arc(b.x + d * 0.4, b.y + d, T.BALL_R, 0, 7); g.fill();
    BF.drawBehind(g, b, z);
    g.save(); g.translate(b.x, b.y); g.rotate(b.rot); put(g, art.ball, 0, 0, z); g.restore();
  }
  function drawGoal(g, now) {
    var x = T.GOAL.x, y = T.GOAL.y, R = T.GOAL.rim, n = G.fx.net / 700, sw = 0, st = 1;
    if (n > 0 && !G.reduce) { sw = Math.sin((1 - n) * 22) * n * 5; st = 1 + 0.25 * Math.sin(Math.min(1, (1 - n) * 3) * Math.PI); if (G.fx.netBig) y += Math.sin((1 - n) * 30) * n * 3; }
    g.strokeStyle = "rgba(255,255,255,.9)"; g.lineWidth = 1.6; g.beginPath();
    var h = T.GOAL.net * st, i;
    for (i = 0; i <= 6; i++) { g.moveTo(x - R + R * 2 * i / 6, y); g.lineTo(x - R * 0.55 + R * 1.1 * i / 6 + sw, y + h); }
    for (i = 1; i <= 3; i++) { var w = R * (1 - 0.12 * i); g.moveTo(x - w + sw * i / 4, y + h * i / 4); g.lineTo(x + w + sw * i / 4, y + h * i / 4); }
    g.stroke();
    g.strokeStyle = "#0B0B0C"; g.lineWidth = 8.5; g.beginPath(); g.ellipse(x, y, R, 7.5, 0, 0, 7); g.stroke();
    g.strokeStyle = "#FF7A14"; g.lineWidth = 5.5; g.beginPath(); g.ellipse(x, y, R, 7.5, 0, 0, 7); g.stroke();
  }
  function drawFlippers(g) {
    G.m.world.flippers.forEach(function (f) {
      g.save(); g.translate(f.x, f.y); g.scale(f.s, 1); g.rotate(f.a);
      var a = 10, b = 7, n = T.FLIP.len;
      function shape() { g.beginPath(); g.arc(0, 0, a, Math.PI / 2, Math.PI * 1.5); g.lineTo(n, -b); g.arc(n, 0, b, -Math.PI / 2, Math.PI / 2); g.closePath(); }
      g.save(); g.translate(0, 3); shape(); g.fillStyle = "rgba(0,0,0,.45)"; g.fill(); g.restore();
      shape(); g.fillStyle = f.up ? "#FF8A1F" : "#ED6D00"; g.fill(); g.lineWidth = 2; g.strokeStyle = "#fff"; g.stroke();
      g.fillStyle = "#fff"; g.beginPath(); g.arc(0, 0, 4, 0, 7); g.fill();
      g.lineWidth = 3; g.strokeStyle = "rgba(255,255,255,.75)"; g.lineCap = "round"; g.beginPath(); g.moveTo(16, 0); g.lineTo(n - 8, 0); g.stroke();
      g.restore();
    });
  }
  function drawLauncher(g, m) {
    var x = T.LANE.x, ln = m.lane, c = ln && !ln.auto ? ln.charge : 0, y = T.LANE.floor + c * 10;
    g.fillStyle = "#8E8E96"; g.fillRect(x - 11, y, 22, 5); g.fillStyle = "#55555c"; g.fillRect(x - 3, y + 5, 6, T.H - y);
    if (c > 0) {                                               // 強さのめもり
      g.fillStyle = "rgba(0,0,0,.6)"; g.fillRect(T.RIGHT - 12, T.LANE.y - 100, 8, 110);
      g.fillStyle = "#FF9A3C"; g.fillRect(T.RIGHT - 11, T.LANE.y + 9 - 108 * c, 6, 108 * c);
    }
  }
  function crown(g, x, y) {
    g.fillStyle = "#FF9A3C"; g.strokeStyle = "#0B0B0C"; g.lineWidth = 1.6; g.beginPath();
    g.moveTo(x - 9, y + 4); g.lineTo(x - 10, y - 5); g.lineTo(x - 4, y - 1); g.lineTo(x, y - 8); g.lineTo(x + 4, y - 1); g.lineTo(x + 10, y - 5); g.lineTo(x + 9, y + 4); g.closePath(); g.fill(); g.stroke();
  }

  /* ---------- 残り 3 秒からのカウントダウン（床に描くので、顔・ボールは隠れない） ---------- */
  var cdShown = 0, cdFor = 0, cdArt = null, cdAt = 0;
  function countNow() { var m = G.m; return m && m.phase === "play" && !m.frozen ? L.countdown(m.time) : 0; }
  function drawCountdown(g) {
    var n = countNow(); if (!n) return;
    if (cdFor !== n) {
      cdFor = n; cdArt = document.createElement("canvas");
      LED.draw(cdArt, n, { pitch: 10 * G.k, thick: 2, len: 5, color: "red", glow: 0.3, glowR: 1.5, pad: 1.6 });
    }
    var w = cdArt.width / G.dpr / G.k, h = cdArt.height / G.dpr / G.k, dpr = Math.min(window.devicePixelRatio || 1, 3) / G.dpr; w /= dpr; h /= dpr;
    var z = G.reduce ? 1 : 1 + 0.3 * Math.pow(Math.max(0, 1 - (G.clock - cdAt) / 300), 2);
    g.globalAlpha = COUNTDOWN_ALPHA * (G.m.score.boost > 0 ? 0.3 : 1);
    g.drawImage(cdArt, T.CX - w * z / 2, 366 - h * z / 2, w * z, h * z); g.globalAlpha = 1;
  }
  function updateCountdown() {
    var n = countNow(); if (n === cdShown) return;
    cdShown = n; cdAt = G.clock;
    $("hud-time").className = "hud-time" + (n ? " cd" + n : "");
    if (n) Sound.play("countdown", n);
  }

  /* ---------- MVP 争い（上位 3 人） ---------- */
  var mvpKey = "", mvpFirst = null;
  function leader() { return mvpFirst; }
  function updateMvp() {
    var r = L.ranking(G.m.score, G.played.map(id)).filter(function (x) { return x.n > 0; }).slice(0, 3);
    var key = r.map(function (x) { return x.id; }).join(), box = $("mvp-race");
    if (key !== mvpKey || !r.length) {
      var changed = mvpFirst && r[0] && r[0].id !== mvpFirst && r[0].n >= 3;
      mvpKey = key; mvpFirst = r[0] ? r[0].id : null; box.innerHTML = r.length ? "" : "<em>まだいません</em>";
      r.forEach(function (x, i) {
        var d = document.createElement("div"); d.className = "mr mr" + (i + 1);
        d.appendChild(Faces.avatar(G.members[x.id], i ? "22px" : "28px"));
        d.insertAdjacentHTML("beforeend", "<b></b>"); box.appendChild(d);
      });
      if (changed) { box.classList.remove("swap"); void box.offsetWidth; box.classList.add("swap"); Sound.play("mvpswap"); }
    }
    r.forEach(function (x, i) { box.children[i].lastChild.textContent = x.n; });
  }

  /* ---------- ネームコール：当たった選手のすぐ横に、背番号と名前が飛び出す ----------
   * 置き場所は、ほかの顔・掛け声とぶつからない側に決めてある（SF・PF は顔の上、C は右上、PG・SG は顔の下）。
   * x は寄せの基準、lo・hi は左右の限り、y は 1 行のときの高さ、up：2 行になるとき上へ伸ばす。
   */
  var NAME = { size: 20, line: 21, life: 1150, pop: 200 };       // size は台の単位（360×640 の画面で 15px 以上になる大きさ）
  function nameSpot(slot) {
    var p = T.posts[slot], R = T.POST_R, c = T.posts[4], left = p.x < T.CX;
    if (slot === 4) return { x: p.x + R + 6, align: 0, lo: p.x + R + 6, hi: T.W - 6, y: p.y - 48, up: true };
    if (slot >= 2) return { x: p.x + (left ? -38 : 38), align: 0.5, lo: left ? 9 : c.x + R + 4, hi: left ? c.x - R - 4 : T.W - 6, y: p.y - R - 13, up: true };   // C の名前に見えないよう、自分の顔のすぐ上・外側へ寄せる
    return { x: p.x, align: 0.5, lo: left ? 36 : T.CX + 4, hi: left ? T.CX - 4 : T.RIGHT - 4, y: p.y + R + 20 };
  }
  function textW(g, t) { font(g, NAME.size); return g.measureText(t).width; }
  function callName(key, num, name, spot, col) {
    var g = G.g, old = G.fx.names[key], id = num + name;
    if (old && old.id === id) { old.t = Math.min(old.t, NAME.pop); old.life = NAME.life; return; }      // 続けて同じ人：出し直さず、延ばすだけ
    var nw = num ? textW(g, num) + 7 : 0, max = spot.hi - spot.lo, lines = [name], cut = Math.max(name.lastIndexOf("・"), name.lastIndexOf(" "));
    if (nw + textW(g, name) > max && cut > 0) lines = [name.slice(0, cut), name.slice(cut + 1)];   // 長い名前は 2 行に
    var w = lines.reduce(function (a, t, i) { return Math.max(a, textW(g, t) + (i ? 0 : nw)); }, 0), z = Math.min(1, max / w);
    var x = Math.max(spot.lo, Math.min(spot.hi - w * z, spot.x - w * z * spot.align)), n = lines.length - 1;
    G.fx.names[key] = { id: id, num: num, nw: nw, lines: lines, x: x, y: spot.y - (spot.up ? n * NAME.line : 0), w: w, z: z, ox: x + w * z * spot.align, col: col, t: 0, life: NAME.life };
  }
  function drawNames(g) {
    var names = G.fx.names;
    Object.keys(names).forEach(function (key) {
      var q = names[key], k = Math.min(1, q.t / NAME.pop), z = q.z * (G.reduce ? 1 : 1 + 0.22 * Math.sin(k * Math.PI) - 0.5 * Math.pow(1 - k, 3));
      g.save(); g.globalAlpha = Math.min(1, q.t / 60 + 0.3, (q.life - q.t) / 220);
      g.translate(q.ox, q.y); g.scale(z, z); font(g, NAME.size); g.textAlign = "left"; g.lineJoin = "round";
      var x0 = (q.x - q.ox) / q.z;
      [0, 1].forEach(function (fill) {                          // 先に全部のふち、あとから文字
        q.lines.forEach(function (t, i) {
          function put1(str, x, col) { if (fill) { g.fillStyle = col; g.fillText(str, x, i * NAME.line); } else { g.lineWidth = 7; g.strokeStyle = "rgba(8,8,9,.92)"; g.strokeText(str, x, i * NAME.line); } }
          if (!i && q.num) put1(q.num, x0, q.col);
          put1(t, x0 + (i ? 0 : q.nw), "#fff");
        });
      });
      g.restore();
    });
  }
  function callPost(m, slot) {
    var near = G.fx.names[{ 2: "p4", 4: "p2" }[slot]];                 // C と SF の名前は上下に並ぶので、前のほうを早めに消す
    if (near) near.life = Math.min(near.life, near.t + 200);
    callName("p" + slot, "#" + m.number, m.name, nameSpot(slot), "#FF9A3C");
  }
  function callCrew(m, e) { var ln = T.lanes[e.i]; callName("crew", "+" + e.pts.toLocaleString(), m.name, { x: ln.x, align: 0.5, lo: 12, hi: T.RIGHT - 6, y: ln.py + T.CREW_R + 32 }, "#FFC870"); }
  function callHc() { callName("hc", "HC", G.hcM.name, { x: 10, align: 0, lo: 10, hi: T.RIGHT - 6, y: T.HC.y + T.HC.r + 17 }, "#FFD65A"); }
  /** 最初の案内：台の上に薄く重ね、打ち出したら消す */
  var guideOn = false;
  function guide(on) {
    var el = $("guide"); guideOn = !!on;
    if (on) el.innerHTML = "ボールを選手に当てよう<small>" + (G.separate ? "左右をタップしてフリッパー" : "どこをタップしてもフリッパーが動きます") + "</small>";
    el.classList.toggle("on", !!on);
  }

  /* ---------- ブーストゲージ・残り時間の札 ---------- */
  function boostText() { var h = L.hcStep(G.m.score.hc); return h.level ? " ×" + L.boostMult(h.mult, true).toFixed(1) : " 2 倍"; }
  var chipKey = "";
  /** 「連続 7 ●○○○」：点は次の段階まで */
  function streakChip() {
    var k = G.m.streak, q = Match.streakStep(k.n), h = "";
    if (!k.n) return "";
    for (var i = 0; i < q.span; i++) h += i < q.filled ? "<i class='on'></i>" : "<i></i>";
    return "<span class='streak s" + q.stage + "'>連続 <b>" + k.n + "</b>" + (h && "<em>" + h + "</em>") + "</span>";
  }
  function updateGauge() {
    var s = G.m.score, on = s.boost > 0;
    $("gauge-fill").style.transform = "scaleX(" + (on ? s.boost / L.P.BOOST_MS : s.gauge / L.P.GAUGE_MAX).toFixed(3) + ")";
    var t = on ? "ブースト中　得点" + boostText() : "ブーストゲージ"; if ($("gauge-label").textContent !== t) $("gauge-label").textContent = t;
    $("scr-game").classList.toggle("fever", on);
    var h = s.pass >= 2 ? "<span class='pass'>パス <b>" + s.pass + "</b> ×" + L.passMult(s.pass).toFixed(1) + "</span>" : "";
    if (s.fast > 0) h += "<span>速攻 3球 <b>" + Math.ceil(s.fast / 1000) + "</b></span>";
    if (s.cheer > 0) h += "<span>声援 ×2 <b>" + Math.ceil(s.cheer / 1000) + "</b></span>";
    h = streakChip() + h;
    if (h !== chipKey) { chipKey = h; $("chips").innerHTML = h; }
  }

  /* ---------- 自己ベストとの競走（SCORE の下のゲージ） ----------
   * 左端 0・右端＝自己ベスト。オレンジ＝今の得点、グレーの印＝「自己ベストのときの今ごろ」。
   * 判定と位置は logic.js（compareBest・raceBar・nextBestCue）。ここは表示だけ。DOM は値が変わったときだけ書く。
   */
  var race = null, RE = null;
  function resetRace() {
    if (!RE) {
      RE = {};
      ["race", "race-left", "race-right", "race-fill", "race-over", "race-best", "race-tip", "race-pace", "race-cue", "hud-score"].forEach(function (id) { RE[id] = document.getElementById(id); });
    }
    race = { fill: 0, best: 1, pace: 0, diff: 0, over: 0, toBest: G.best.score, textAt: 0, left: null, right: null, cls: null, tf: {}, burstAt: 0, recorded: false };
    G.recordUntil = 0;
    clearTimeout(cueTimer); RE["race-cue"].className = "race-cue";
    RE["hud-score"].classList.remove("close", "new");
  }
  function setTf(id, v) { if (race.tf[id] !== v) { race.tf[id] = v; RE[id].style.transform = v; } }
  function pct(v) { return (v * 100).toFixed(2) + "%"; }
  function signed(n) { return (n > 0 ? "+" : n < 0 ? "−" : "±") + Math.abs(n).toLocaleString(); }
  function cmpBest() { return L.compareBest(G.score(), G.best.score, G.best.timeline, L.elapsed(G.m.half, G.m.time)); }
  function updateRace(dt) {
    if (!race) return;
    var best = G.best.score, now = performance.now(), cmp = cmpBest();
    var burst = race.burstAt && now - race.burstAt < 380;           // 更新した瞬間：いったん満タンにしてから「更新中」の形へ
    var to = burst ? { fill: 1, best: 1, pace: cmp.pace / best } : L.raceBar(cmp, best);
    var k = !dt || G.reduce ? 1 : 1 - Math.exp(-dt / 110), kp = !dt || G.reduce ? 1 : 1 - Math.exp(-dt / 160);
    race.fill += (to.fill - race.fill) * k; race.best += (to.best - race.best) * k; race.pace += (to.pace - race.pace) * k;
    race.diff += (cmp.diff - race.diff) * kp; race.over += (cmp.over - race.over) * kp; race.toBest += (cmp.toBest - race.toBest) * kp;
    var over = cmp.mode === "over" && !burst;
    var cls = "race " + (over ? "over" : cmp.mode === "over" ? "chase" : cmp.mode) + (cmp.mode === "none" ? "" : cmp.diff > 0 ? " lead" : " behind") +
      (cmp.mode === "chase" && cmp.ratio >= 0.8 ? " near" : "") + (burst ? " burst" : "") +
      (race.pace < 0.14 ? " pl" : race.pace > 0.86 ? " pr" : "");
    if (cls !== race.cls) { race.cls = cls; RE.race.className = cls; }
    if (cmp.mode === "none") {
      if (race.left !== "none") { race.left = "none"; RE["race-left"].textContent = "最初の記録を作ろう"; RE["race-right"].textContent = ""; }
      return;
    }
    setTf("race-fill", "scaleX(" + Math.min(race.fill, race.best).toFixed(4) + ")");
    setTf("race-over", "translateX(" + pct(race.best) + ") scaleX(" + Math.max(0, race.fill - race.best).toFixed(4) + ")");
    setTf("race-best", "translateX(" + pct(race.best) + ")");
    setTf("race-tip", "translateX(" + pct(Math.min(1, race.fill)) + ")");
    setTf("race-pace", "translateX(" + pct(race.pace) + ")");
    if (dt && now - race.textAt < 70) return;                        // 数字は 1 秒に 14 回まで
    race.textAt = now;
    function near(v, target) { return Math.abs(v - target) < 10 ? target : Math.round(v / 10) * 10; }
    var left = cmp.mode === "over" ? "自己ベスト <b>+" + Math.max(10, near(race.over, cmp.over)).toLocaleString() + "</b> 更新中"
      : "自己ベスト " + best.toLocaleString() + (cmp.toBest ? "　あと <b>" + near(race.toBest, cmp.toBest).toLocaleString() + "</b>" : "　<b>並んだ！</b>");
    var d = near(race.diff, cmp.diff), right = (d > 0 ? "▲ " : d < 0 ? "▼ " : "") + "ペース <b>" + signed(d) + "</b>";
    if (left !== race.left) { race.left = left; RE["race-left"].innerHTML = left; }
    if (right !== race.right) { race.right = right; RE["race-right"].innerHTML = right; }
  }
  /** ゲージの文字の行に重ねる短い合図（盤面には出さない） */
  var cueTimer = 0;
  function raceCue(text, kind, ms) {
    var el = RE["race-cue"];
    el.textContent = text; el.className = "race-cue"; void el.offsetWidth; el.className = "race-cue show " + (kind || ""); el.style.animationDuration = (ms || 1500) + "ms";
    clearTimeout(cueTimer); cueTimer = setTimeout(function () { el.className = "race-cue"; }, ms || 1500);
  }
  function checkBestCue() {
    var st = G.st;
    if (G.clock < st.cueHold) return;
    var cue = L.nextBestCue(st.cue, G.score(), G.best.score);
    if (!cue) return;
    if (cue.id === "record") return recordMoment();
    if (cue.id === "half") raceCue("折り返し！");
    if (cue.id === "near") raceCue("自己ベストまであと " + cue.toBest.toLocaleString());
    if (cue.id === "close") { raceCue("あと少し！", "strong"); RE["hud-score"].classList.add("close"); }
    if (cue.id === "plus") raceCue("+" + cue.n.toLocaleString(), "gold");
    Sound.play(cue.id === "plus" ? "bestplus" : "bestcue", st.cue.stage);
  }
  /* ---------- HC の作戦（COACH'S CALL） ---------- */
  var hcShown = null, hcPending = null;
  function resetHc() { hcShown = null; hcPending = null; G.hcUntil = 0; var f = $("hc-face"); f.innerHTML = ""; f.appendChild(Faces.avatar(G.hcM, "20px")); }
  function updateHcBadge() {
    var s = G.m.score, st = L.hcStep(s.hc), key = s.hc + "|" + (s.boost > 0);
    if (key === hcShown) return;
    hcShown = key; var dots = "";
    for (var i = 0; i < st.span; i++) dots += "<i" + (i < st.filled ? " class='on'" : "") + "></i>";
    $("hc-badge").classList.toggle("active", st.level > 0);
    $("hc-mult").textContent = "×" + L.boostMult(st.mult, s.boost > 0).toFixed(1); $("hc-dots").innerHTML = st.next ? dots : "MAX";
  }
  function bumpHc() { setTimeout(function () { var el = $("hc-badge"); el.classList.remove("bump"); void el.offsetWidth; el.classList.add("bump"); }, G.reduce ? 0 : 520); }
  /** 段階が上がった合図（NEW RECORD! が出ていれば終わるまで待つ） */
  function checkHc() { if (hcPending && performance.now() >= (G.recordUntil || 0)) { var up = hcPending; hcPending = null; hcMoment(up); } }
  function hcMoment(up) {
    var text = "得点 ×" + up.mult.toFixed(1), ms = 1500 + up.level * 200;
    Sound.play("hccall", up.level); vibrate([30, 40, 50]);
    if (G.m.phase !== "play") { raceCue(up.call + " " + text, "hc"); return; }
    if (G.reduce) return bigText(up.call, "hc", { sub: text, ms: ms, pr: 5 });
    var layer = $("fx-layer"); layer.querySelectorAll(".big-text, .cutin").forEach(function (o) { o.remove(); });
    var el = document.createElement("div"); el.className = "cutin cutin-hc lv" + up.level; el.style.animationDuration = ms + "ms";
    var av = Faces.avatar(G.hcM, "76px"); av.classList.add("ring-gold", "cutin-av"); el.appendChild(av);
    el.insertAdjacentHTML("beforeend", "<div class='cutin-text'><small>HC の作戦</small><div class='hc-call'>" + esc(up.call) + "</div><div class='hc-x'>" + text + "</div></div>");
    layer.appendChild(el); setTimeout(function () { el.remove(); }, ms);
    bt = { pr: 5, until: performance.now() + ms * 0.75 };
    if (window.FX) FX.rain([0, 40, 60, 100][up.level], { spread: 500, life: 2200, fill: 0.35, colors: GOLD.parts });
  }
  /** 試合中に自己ベストを超えた瞬間（操作は止めない） */
  function recordMoment() {
    race.burstAt = performance.now(); clearTimeout(cueTimer); RE["race-cue"].className = "race-cue";
    RE["hud-score"].classList.remove("close"); RE["hud-score"].classList.add("new");
    Sound.play("newrecord"); vibrate([40, 40, 40, 40, 90]);
    if (G.m.phase !== "play") raceCue("NEW RECORD!", "gold");
    else { bigText("NEW RECORD!", "record", { sub: "自己ベスト更新！", ms: 1900, pr: 8 }); G.recordUntil = performance.now() + 1425; }
    if (window.FX && !G.reduce) {
      var c = FX.centerOf(RE["race-fill"].parentNode), w = RE["race-fill"].parentNode.offsetWidth;
      for (var i = 0; i < 6; i++) FX.burst(c.x + w * (i / 5 - 0.5), c.y, 9, 0.55);
      FX.rain(90, { spread: 700, life: 2600, fill: 0.4 });
    }
  }

  /* ---------- 上の表示 ---------- */
  var lastTimeShown = null, lastScore = null;
  G.updateHud = function (dt) {
    var m = G.m, s = m.score, sec = Math.ceil(m.time / 1000), key = sec + "@" + window.devicePixelRatio + (window.innerHeight <= 700 ? "s" : "");
    if (s.score !== lastScore) { lastScore = s.score; $("score").textContent = s.score.toLocaleString(); $("hud-score").classList.toggle("wide", s.score >= 100000); }
    $("hud-half").textContent = m.half === 1 ? "前半" : "後半";
    if (key !== lastTimeShown) {                              // LED は数字が変わったときだけ描く
      lastTimeShown = key;
      LED.draw($("time-led"), (sec < 10 ? " " : "") + sec, { pitch: window.innerHeight <= 700 ? 2.2 : 2.67, thick: 2, len: 4, color: sec <= L.COUNT_FROM ? "red" : "amber", off: true });
      $("hud-time").setAttribute("aria-label", "残り" + sec + "秒");
    }
    updateCountdown(); updateHcBadge(); updateGauge(); updateRace(dt);
    if (G.active) Sound.scene(s.boost > 0 ? "fever" : sec <= 10 ? "last10" : "game");
  };

  /* ---------- 結果 ---------- */
  G.result = function () {
    var s = G.m.score, c = s.counts;
    return { score: s.score, timeline: G.m.timeline.slice(), hc: s.hc, counts: c, shots: c.two + c.three + c.dunk, expGain: s.expGain,
      hits: Object.keys(s.hits).reduce(function (a, k) { return a + s.hits[k]; }, 0), mvp: L.pickMvp(s, G.played.map(id)), buzzer: G.st.buzzer };
  };

  /* ---------- 確かめ用の口（?debug=1 のときだけ app.js がボタンを出す） ---------- */
  G.debug = {
    ball: function () { return G.m.active().filter(function (b) { return !b.held; })[0]; },
    put: function (x, y, vx, vy) { var b = G.debug.ball(); if (!b && G.m.lane) { G.m.launch(0.5); b = G.debug.ball(); } if (b) { b.x = b.px = x; b.y = b.py = y; b.vx = vx; b.vy = vy; b.launchedAt = -99999; b.shotAt = 0; b.track = null; b.out = false; b.touch = {}; } return b; },
    dunk: function () { G.debug.put(T.CX, T.RAMP.y + 18, 0, -620); },
    three: function () { G.debug.put(34, T.THREE.gate + 10, 0, -500); },
    two: function () { G.debug.put(T.CX, T.GOAL.y + 14, 0, -40); },
    five: function () { G.m.score.five = [true, true, true, true, false]; G.debug.put(T.posts[4].x + 30, T.posts[4].y + 50, -200, -330); },
    fast: function () { G.m.score.targets = [true, true, false, true, true]; G.debug.put(T.CX, T.targets[2].y - 24, 0, 250); },
    cheer: function () { G.m.score.lanes = [true, false, true]; G.debug.put(T.CX, 40, 0, 120); },
    hc: function () { G.m.hcAt = -9999; G.debug.put(T.HC.x + 50, T.HC.y - 12, -300, 0); },
    boost: function () { G.m.score.gauge = L.P.GAUGE_MAX - 1; G.debug.put(T.posts[2].x + 45, T.posts[2].y - 20, -300, 0); },
    balto: function () { G.debug.put(20, T.OUT.y - 28, 0, 200); },
    drop: function () { G.debug.put(T.CX, T.DRAIN_Y - 32, 0, 300); },
    /** 連続の回数を決める（段階が上がれば、その演出も出る）。引数なし：次の段階へ */
    streak: function (n) {
      var k = G.m.streak, b = G.debug.ball() || G.m.world.balls[0] || { x: T.CX, y: 400 }, old = k.stage;
      if (n === undefined) n = (Match.STREAK_STEPS[k.stage - 1] || { at: k.n + 1 }).at;
      var q = Match.streakStep(n); k.n = n; k.stage = q.stage;
      if (q.stage > old) onEvent({ t: "streakup", stage: q.stage, n: n, call: q.call, x: b.x, y: b.y });
    },
    streak0: function () { G.debug.streak(0); },
    time: function (ms) { G.m.time = ms; },
    score: function (n) { G.m.score.score = n; }
  };

  window.Game = G;
})();
