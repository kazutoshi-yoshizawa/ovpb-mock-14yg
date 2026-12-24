/* 試合の進行（DOM に頼らない）：物理・時計・得点をつなぐ。画面（game.js）と自動プレイ（tests/sim.js）は、同じこれを動かす。
 * 使い方：m = Match.create({...}); m.startHalf(1); 毎コマ m.input を書いて m.update(経過ms) → 起きたことの一覧が返る。 */
(function (root) {
  "use strict";
  var node = typeof module !== "undefined" && module.exports;
  var L = node ? require("./logic.js") : root.Logic;
  var T = node ? require("./table.js") : root.Table;
  var P = node ? require("./physics.js") : root.Physics;
  var M = {};

  M.AUTO_LAUNCH = 3000;      // さわらなければ自動で打ち出すまで
  M.OVERTIME_MAX = 3000;     // 時間切れのあとの「ラストプレー」の長さ。フリッパーは動く。落ちるか、この時間で終わる
  var STEP_MS = 1000 / T.HZ, FLIP_Y = T.flippers[0].y;
  var FLY_MS = { three: 620, dunk: 520, balto: 420 }, NET_MS = 520;
  var RELAUNCH = { turnover: 900, retry: 450, quick: 250 };   // 落ちてから、次のボールがランチャーに出るまで

  /* 「連続」：ボールを落とさずに当てた回数（見た目と音だけに使う。得点・ボールの動きには関係しない）。at 回からその段階になる */
  M.STREAK_STEPS = [{ at: 5, call: "HEAT UP!" }, { at: 10, call: "ON FIRE!" }, { at: 20, call: "UNSTOPPABLE!" }];
  /** n 回のときの段階（1〜4）。filled／span：次の段階までの、たまった数・必要な数（いちばん上なら span 0） */
  M.streakStep = function (n) {
    var i = 0;
    while (i < M.STREAK_STEPS.length && n >= M.STREAK_STEPS[i].at) i++;
    var cur = M.STREAK_STEPS[i - 1], nx = M.STREAK_STEPS[i], from = cur ? cur.at : 0;
    return { stage: i + 1, call: cur ? cur.call : null, filled: nx ? n - from : 0, span: nx ? nx.at - from : 0 };
  };

  M.create = function (o) {
    var rng = o.rng || L.rng(o.seed);
    var m = {
      rng: rng, world: P.create(T, rng), score: L.newScore(o.lineup, o.crew),
      input: { left: false, right: false, launch: false },
      phase: "idle",           // idle／play（試合中）／over（時間切れ、ボールが落ちるのを待つ）／done
      half: 1, time: L.HALF_MS, frozen: true, timeline: [], clock: 0,
      queue: [],               // これからランチャーに出るボール [{ at, auto }]
      lane: null,              // ランチャーにあるボール { ball, wait, charge, charging, auto }
      balto: [L.P.BALTO_PER_HALF, L.P.BALTO_PER_HALF], events: [], acc: 0, overT: 0,
      streak: { n: 0, stage: 1 }   // 連続（台の上のボール全部で 1 つ）
    };
    m.baltoLeft = L.P.BALTO_PER_HALF;
    ["startHalf", "update", "nextHalf", "active", "launch"].forEach(function (k) { m[k] = API[k].bind(null, m); });
    return m;
  };

  function emit(m, ev) { m.events.push(ev); return ev; }
  function active(m) { return m.world.balls.filter(function (b) { return !m.lane || b !== m.lane.ball; }); }
  function enqueue(m, delay, auto) { m.queue.push({ at: m.clock + delay, auto: !!auto }); }
  function removeBall(m, b) { m.world.balls = m.world.balls.filter(function (x) { return x !== b; }); }

  /** 選手・的・HC・応援レーン・シュートのたびに 1 つ数える。b：当たったボール */
  function addStreak(m, b) {
    var k = m.streak, st = M.streakStep(++k.n), up = st.stage > k.stage;
    k.stage = st.stage;
    if (up) emit(m, { t: "streakup", stage: st.stage, n: k.n, call: st.call, x: b.x, y: b.y });
  }
  function endStreak(m, b) {
    var k = m.streak;
    if (k.n) emit(m, { t: "streakend", stage: k.stage, n: k.n, x: b.x, y: b.y });
    m.streak = { n: 0, stage: 1 };
  }

  var API = {
    active: active,
    startHalf: function (m, half) {
      m.half = half; m.time = L.HALF_MS; m.phase = "play"; m.frozen = true; m.overT = 0;
      m.world.balls = []; m.queue = []; m.lane = null; m.baltoLeft = L.P.BALTO_PER_HALF;
      m.score.over = false; m.score.half = half; m.streak = { n: 0, stage: 1 };
      enqueue(m, 0, false);
    },
    nextHalf: function (m, lineup) { L.nextHalf(m.score, lineup); },
    /** 打ち出す。power：0〜1 */
    launch: function (m, power) {
      if (!m.lane) return;
      var b = m.lane.ball;
      b.vy = -(T.LAUNCH.vMin + (T.LAUNCH.vMax - T.LAUNCH.vMin) * Math.max(0, Math.min(1, power)));
      b.vx = 0; b.held = false; b.launchedAt = m.clock; b.lastPost = null;
      m.lane = null; m.frozen = false;
      emit(m, { t: "launch", power: power, ball: b });
    },
    /** dt（ms）だけ進める。起きたことの一覧を返す */
    update: function (m, dt) {
      m.events = [];
      if (m.phase !== "play" && m.phase !== "over") return m.events;
      m.acc += dt;
      while (m.acc >= STEP_MS && (m.phase === "play" || m.phase === "over")) { m.acc -= STEP_MS; tick(m); }
      return m.events;
    }
  };

  function tick(m) {
    var s = m.score, w = m.world, i;
    m.clock += STEP_MS;
    // 時計：ブースト中と、打ち出しを待っている間（開始・やり直し）は止まる
    if (m.phase === "play") {
      m.time = L.stepTime(m.time, STEP_MS, s.boost > 0 || m.frozen);
      L.recordTimeline(m.timeline, L.elapsed(m.half, m.time), s.score);
      if (m.time <= 0) timeUp(m);
    } else m.overT += STEP_MS;
    if (!m.frozen) L.tickScore(s, STEP_MS).forEach(function (k) { emit(m, { t: "end", what: k }); if (k === "fast") endFast(m); });
    // フリッパー（時間切れのあとも、ボールが残っている間は動く）
    for (i = 0; i < 2; i++) {
      var f = w.flippers[i], up = !!(f.side === "L" ? m.input.left : m.input.right);
      if (up && !f.up) emit(m, { t: "flip", side: f.side });
      f.up = up;
    }
    launcher(m);
    w.balls.forEach(function (b) { if (b.fly) fly(m, b); });
    P.step(w);
    contacts(m);
    w.balls.slice().forEach(function (b) { if (!b.held) { sensors(m, b); if (w.balls.indexOf(b) >= 0) watch(m, b); } });
    if (m.phase === "over" && (!w.balls.length || m.overT > M.OVERTIME_MAX)) finish(m);
  }

  /* ---------- ランチャー ---------- */
  function launcher(m) {
    if (!m.lane && m.queue.length && m.clock >= m.queue[0].at && m.phase === "play") {
      var q = m.queue.shift(), b = P.addBall(m.world, T.LANE.x, T.LANE.y + 2, 0, 0);
      b.held = true;
      m.lane = { ball: b, wait: 0, charge: 0, charging: false, auto: q.auto, armed: !m.input.launch };
      emit(m, { t: "ready", auto: q.auto });
    }
    var ln = m.lane;
    if (!ln) return;
    ln.wait += STEP_MS;
    if (ln.auto) { if (ln.wait >= 200) API.launch(m, 0.15 + m.rng() * 0.85); return; }
    if (!m.input.launch) ln.armed = true;                    // 前から押しっぱなしの指では始まらない（一度離してから）
    if (ln.armed && m.input.launch) {
      ln.charging = true; ln.charge = Math.min(1, ln.charge + STEP_MS / T.LAUNCH.charge);
    } else if (ln.charging) return API.launch(m, ln.charge);
    if (!ln.charging && ln.wait >= M.AUTO_LAUNCH) API.launch(m, 0.3 + m.rng() * 0.5);
  }

  /* ---------- 当たり → 得点 ---------- */
  function contacts(m) {
    var hits = m.world.hits, s = m.score;
    m.world.hits = [];
    hits.forEach(function (h) {
      if (h.t === "circle" && h.kind === "post") {
        if (m.clock - (h.ball.touch["p" + h.i] || -999) < 90) return;       // 同じ所の二度打ちを数えない
        h.ball.touch["p" + h.i] = m.clock; h.ball.lastPost = h.i;
        var ev = L.hitPost(s, h.i); ev.x = h.x; ev.y = h.y; emit(m, ev); after(m, ev); addStreak(m, h.ball);
      } else if (h.t === "circle" && h.kind === "hc") {
        if (m.clock - (m.hcAt || -9999) < 700) return;
        m.hcAt = m.clock;
        var e2 = L.hitHC(s); emit(m, e2); after(m, e2); addStreak(m, h.ball);
      } else emit(m, { t: "bump", what: h.t === "circle" ? h.kind : h.t === "wall" ? h.kind : h.t, v: h.v, x: h.x, y: h.y, active: h.active });
    });
  }
  function after(m, ev) { if (ev.boost) emit(m, { t: "boost" }); }

  function sensors(m, b) {
    var s = m.score, i;
    function crossedY(y) { return (b.py - y) * (b.y - y) <= 0 && b.py !== b.y; }
    // 応援レーン
    for (i = 0; i < T.lanes.length; i++) {
      var ln = T.lanes[i];
      if (Math.abs(b.x - ln.x) < T.LANE_HALF && crossedY(ln.y) && m.clock - (b.touch["l" + i] || -9999) > 600) {
        b.touch["l" + i] = m.clock;
        var e = L.passLane(s, i); emit(m, e); if (e.cheer) emit(m, { t: "cheer" }); after(m, e); addStreak(m, b);
      }
    }
    // V・I・K・E・S の的
    for (i = 0; i < T.targets.length; i++) {
      var tg = T.targets[i];
      if (!s.targets[i] && Math.abs(b.x - tg.x) < tg.half + 4 && crossedY(tg.y)) {
        var e3 = L.hitTarget(s, i);
        b.vx *= 0.92; b.vy *= 0.92;
        emit(m, e3); after(m, e3);
        if (e3.fast) startFast(m);
        addStreak(m, b);
      }
    }
    // シュート
    if (m.clock - (b.shotAt || -9999) > 900) {
      if (b.vy < -T.RAMP.v && Math.abs(b.x - T.RAMP.x) < T.RAMP.half && crossedY(T.RAMP.y)) return shoot(m, b, "dunk");
      if (b.vy < -T.THREE.v && crossedY(T.THREE.gate) && (b.x < T.LEFT + T.THREE.w || (b.x > T.RIGHT - T.THREE.w && b.x < T.RIGHT))) return shoot(m, b, "three");
      if (Math.hypot(b.x - T.GOAL.x, b.y - T.GOAL.y) < T.GOAL.r) return score(m, b, "two");
    }
    // 端の穴・下に落ちた
    if (b.y > T.OUT.y && b.x < T.RIGHT && (b.x < T.OUT.xl || b.x > T.OUT.xr) && !b.out) {
      b.out = true;
      if (m.phase === "play" && m.baltoLeft > 0) return balto(m, b, b.x < T.CX ? 0 : 1);
    }
    if (b.y > T.DRAIN_Y || b.x < -20 || b.x > T.W + 20 || b.y < -20 || b.x !== b.x) drained(m, b);
    else if (b.x > T.RIGHT && b.y > T.LANE.y - 4 && Math.abs(b.vy) < 30 && m.clock - (b.launchedAt || 0) > 300) {
      removeBall(m, b); m.queue.unshift({ at: m.clock, auto: true });     // 打ち出しが弱くて戻ってきた：もう一度
    }
  }

  /* ---------- シュート（決まる所まで、ボールは決まった道を飛ぶ） ---------- */
  function shoot(m, b, kind) {
    b.held = true;
    b.fly = { kind: kind, t: 0, dur: FLY_MS[kind], x0: b.x, y0: b.y, x1: T.GOAL.x, y1: T.GOAL.y, done: function () { score(m, b, kind); } };
    emit(m, { t: "shoot", kind: kind, x: b.x, y: b.y });
  }
  function fly(m, b) {
    var f = b.fly; f.t += STEP_MS;
    var k = Math.min(1, f.t / f.dur);
    if (f.kind === "net") { b.x = T.GOAL.x; b.y = T.GOAL.y + (T.GOAL.net - 4) * k; }
    else {
      b.x = f.x0 + (f.x1 - f.x0) * k; b.y = f.y0 + (f.y1 - f.y0) * k;
      if (f.kind === "three") b.y -= Math.sin(k * Math.PI) * 70;           // 山なり
      b.rot += 0.03;
    }
    b.lift = f.kind === "net" ? 0 : Math.sin(k * Math.PI);                  // 描くとき、浮いている分だけ大きくする
    if (k >= 1) { b.fly = null; b.lift = 0; f.done(); }
  }
  function score(m, b, kind) {
    var ev = L.shot(m.score, kind, b.lastPost);
    b.lastPost = null; b.held = true; b.shotAt = m.clock + NET_MS; b.x = T.GOAL.x; b.y = T.GOAL.y;
    b.fly = { kind: "net", t: 0, dur: NET_MS, done: function () {
      b.held = false; b.vx = (m.rng() < 0.5 ? -1 : 1) * (130 + m.rng() * 90); b.vy = 20; b.y = T.GOAL.y + 14; b.track = null;
    } };
    emit(m, ev); after(m, ev); addStreak(m, b);
  }

  /* ---------- 落ちた・助ける ---------- */
  function balto(m, b, side) {
    m.baltoLeft--;
    var ev = L.baltoSave(m.score); ev.side = side; ev.left = m.baltoLeft; emit(m, ev);
    b.held = true;
    var dir = side ? -1 : 1;
    b.fly = { kind: "balto", t: 0, dur: FLY_MS.balto, x0: b.x, y0: b.y, x1: T.CX - dir * 72, y1: FLIP_Y - 80, done: function () {
      b.held = false; b.out = false; b.vx = dir * (40 + m.rng() * 60); b.vy = -(560 + m.rng() * 80); b.track = null;
    } };
  }
  function drained(m, b) {
    var s = m.score;
    removeBall(m, b);
    if (m.phase !== "play") return emit(m, { t: "drain", x: b.x, last: !active(m).length });
    s.counts.drain++;
    if (s.boost > 0 || s.fast > 0) { enqueue(m, RELAUNCH.quick, true); return emit(m, { t: "drain", x: b.x, quick: true }); }   // ブースト・FAST BREAK 中はすぐ戻る
    if (active(m).length || m.lane || m.queue.length) return emit(m, { t: "drain", x: b.x });
    if (m.clock - b.launchedAt < L.P.RETRY_MS) {              // 打ち出してすぐ：やり直し（次が出るまで時計も止める）
      s.counts.retry++; m.frozen = true; enqueue(m, RELAUNCH.retry, true);
      return emit(m, { t: "retry", x: b.x });
    }
    emit(m, L.turnover(s)); endStreak(m, b); enqueue(m, RELAUNCH.turnover, false);
  }
  function startFast(m) {
    emit(m, { t: "fast" });
    var have = active(m).length + m.queue.length + (m.lane ? 1 : 0);
    for (var i = have; i < L.P.FAST_BALLS; i++) enqueue(m, 300 + (i - have) * 550, true);
  }
  /** 15 秒たったら 1 個に戻す（いちばん上にあるボールを残す） */
  function endFast(m) {
    var bs = active(m).slice().sort(function (a, b) { return a.y - b.y; });
    if (bs.length) { m.queue = []; if (m.lane && m.lane.auto) { removeBall(m, m.lane.ball); m.lane = null; } }
    bs.slice(1).forEach(function (b) { emit(m, { t: "bench", x: b.x, y: b.y }); removeBall(m, b); });
    if (!bs.length && m.queue.length > 1) m.queue.length = 1;
  }

  /* ---------- 止まった・同じ所を回っている ---------- */
  function watch(m, b) {
    if (b.x > T.RIGHT && b.y > 120) return;                   // 打ち出しの通り道
    var k = b.track;
    if (!k) { b.track = { at: m.clock, x: b.x, y: b.y, log: [] }; return; }
    if (m.clock - k.at < 250) return;
    k.at = m.clock; k.log.push({ x: b.x, y: b.y });
    if (k.log.length > 24) k.log.shift();
    var onUp = m.world.flippers.some(function (f) { return f.up && Math.abs(b.x - f.x) < 80 && b.y > FLIP_Y - 80; });   // フリッパーを上げて止めているとき
    function box(n) {
      if (k.log.length < n) return Infinity;
      var a = k.log.slice(-n), xs = a.map(function (p) { return p.x; }), ys = a.map(function (p) { return p.y; });
      return Math.max(Math.max.apply(null, xs) - Math.min.apply(null, xs), Math.max.apply(null, ys) - Math.min.apply(null, ys));
    }
    var stuck = box(onUp ? 12 : 5) < 8, loop = box(24) < 75;     // 1.25 秒ほとんど動かない（止めているときは 3 秒）／6 秒ずっと狭い所
    if (!stuck && !loop) return;
    b.vx = (b.x < T.CX ? 1 : -1) * (120 + m.rng() * 140); b.vy = -(260 + m.rng() * 160);
    b.track = null;
    emit(m, { t: "nudge", x: b.x, y: b.y });
  }

  /* ---------- 時間切れ ---------- */
  function timeUp(m) {
    m.phase = "over"; m.overT = 0; m.queue = [];
    if (m.lane) { removeBall(m, m.lane.ball); m.lane = null; }
    m.score.over = true;
    emit(m, { t: "timeup", half: m.half, balls: m.world.balls.length });
  }
  function finish(m) {
    m.phase = "done"; m.world.balls = []; m.score.boost = 0; m.score.cheer = 0;
    if (m.score.fast > 0) { m.score.fast = 0; m.score.targets = [false, false, false, false, false]; }
    L.closeTimeline(m.timeline, m.half, m.score.score);
    emit(m, { t: "halfend", half: m.half });
  }

  if (node) module.exports = M;
  else root.Match = M;
})(typeof window !== "undefined" ? window : this);
