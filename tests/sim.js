/* 自動プレイで得点のバランスを確かめる。 node tests/sim.js [試合数] [json]
 * A：でたらめに連打／B：ボールが来たら打つ（ふつうの人）／C：タイミングが正確（上手な人） */
"use strict";
const L = require("../js/logic.js"), T = require("../js/table.js"), M = require("../js/match.js"), P = require("../js/physics.js");
global.window = {}; require("../data/members.js");
const MEMBERS = L.gameMembers(window.MEMBERS);
const FRAME = 1000 / 60, FY = T.flippers[0].y;   // FY：フリッパーの高さ（下の目安はここからの距離）
// 数値をためし変えする口： T_G=500 T_POST_KICK=200 T_FLIP.wUp=12 P_GAUGE_MAX=70 node tests/sim.js
Object.keys(process.env).forEach(k => {
  const o = /^T_/.test(k) ? T : /^P_[A-Z]/.test(k) ? L.P : null; if (!o) return;
  const path = k.slice(2).split("."), last = path.pop(); path.reduce((x, y) => x[y], o)[last] = +process.env[k];
});
T.circles.forEach(c => { if (c.kind === "post") Object.assign(c, { kick: T.POST_KICK, x: T.posts[c.i].x, y: T.posts[c.i].y }); });   // T_posts.0.x=262 のように位置も変えられる

function gauss(rng) { let s = 0; for (let i = 0; i < 6; i++) s += rng(); return (s - 3) / 0.7071; }
/** ボールが当たる所（t：0＝付け根、1＝先）と、フリッパーの面までの距離（下げた状態） */
function onFlipper(b, f) {
  const ex = f.s * Math.cos(T.FLIP.rest) * T.FLIP.len, ey = Math.sin(T.FLIP.rest) * T.FLIP.len;
  const t = ((b.x - f.x) * ex + (b.y - f.y) * ey) / (T.FLIP.len ** 2);
  return { t, d: Math.hypot(b.x - f.x - ex * t, b.y - f.y - ey * t) - T.BALL_R - T.FLIP.r };
}
const SKILL_MS = 40;   // C の指のずれ（標準偏差）
/** 今から何 ms 後に打つのがいちばんよいか（打たないほうがよければ null）。物理だけを 0.9 秒先まで動かして比べる */
function foresee(m) {
  let best = null, bestV = -Infinity;
  for (const d of [null, 0, 30, 60, 90, 120, 150, 180, 220]) {
    const w = P.create(T, () => 0.5), src = m.active().filter(b => !b.held);
    src.forEach(b => P.addBall(w, b.x, b.y, b.vx, b.vy));
    w.flippers.forEach((f, i) => { f.a = m.world.flippers[i].a; });
    let v = 0;
    for (let i = 0; i < 0.9 * T.HZ; i++) {
      const t = i * 1000 / T.HZ;
      w.flippers.forEach(f => { f.up = d !== null && t >= d && t < d + 110; });
      P.step(w);
      for (const b of w.balls.slice()) {
        if (b.y > FY + 70) { v -= 6; w.balls.splice(w.balls.indexOf(b), 1); continue; }
        if (b.py >= T.RAMP.y && b.y < T.RAMP.y && b.vy < -T.RAMP.v && Math.abs(b.x - T.RAMP.x) < T.RAMP.half - 3) { v += 5; b.vy = 0; b.y = T.posts[4].y - 16; }
        if (b.py >= T.THREE.gate && b.y < T.THREE.gate && b.vy < -T.THREE.v && (b.x < 40 || (b.x > 332 && b.x < 366))) { v += 3; b.vy = 0; b.y = T.posts[4].y - 16; }
      }
      v += w.hits.filter(h => h.t === "circle" && h.v > 0 && h.kind === "post").length * 0.3 + w.hits.filter(h => h.kind === "hc" && h.v > 0).length * 0.6; w.hits = [];
    }
    w.balls.forEach(b => { if (b.y > FY - 40) v -= 1; });
    if (d === null) v += 0.05;
    if (v > bestV) { bestV = v; best = d; }
  }
  return best;
}
function player(kind, rng) {
  let hold = 0, next = 0, plan = null, seen = false, think = 0, chargeTo = null, react = 0;
  return function (m, now) {
    const inp = m.input;
    // 打ち出し：A は押さない（自動）、B・C は 0.4〜1 秒で押して離す
    if (m.lane && !m.lane.auto && kind !== "A") {
      if (chargeTo === null) { chargeTo = kind === "C" ? 0.35 + rng() * 0.3 : 0.1 + rng() * 0.9; react = now + (kind === "C" ? 250 : 450 + rng() * 500); }
      inp.launch = now >= react && m.lane.charge < chargeTo;
    } else { chargeTo = null; inp.launch = false; }
    if (kind === "M") { inp.left = inp.right = now % 180 < 70; return; }   // できるだけ速い連打（1 秒 5〜6 回。KINDS=M で出す）
    if (kind === "A") {
      if (now >= next) { hold = now + 90 + rng() * 120; next = now + 200 + rng() * 450; }
      inp.left = inp.right = now < hold;
      return;
    }
    // B・C：フリッパーで打てる所に来たボールを探す。B は来たら打つ。C は「いつ打つと、どこへ飛ぶか」を読んで打つ（指のずれは残る）
    if (plan !== null && now >= plan) { hold = now + (kind === "C" ? 110 : 150); plan = null; seen = false; }
    if (kind === "C") {
      if (plan === null && now >= hold + 60 && now >= think) {
        const near = m.active().some(b => !b.held && b.vy > -40 && b.y > FY - 65 && b.y < FY + 50);
        if (near) {
          const best = foresee(m);
          if (best !== null && best <= 60) plan = now + Math.max(0, best + gauss(rng) * SKILL_MS);
          think = now + 30;
        }
      }
    } else {
      let near = null;
      m.active().forEach(b => {
        if (b.held || b.vy < -40 || b.y > FY + 55) return;
        m.world.flippers.forEach(f => { const q = onFlipper(b, f); if (q.t > 0.1 && q.t < 1.2 && q.d - Math.max(0, b.vy) * 0.06 < 4) near = b; });
      });
      if (near && !seen) { seen = true; if (rng() > 0.1) plan = now + Math.max(0, 30 + gauss(rng) * 45); }
      if (!near) seen = false;
    }
    inp.left = inp.right = now < hold;
  };
}

function playMatch(kind, seed, counts) {
  const rng = L.rng(seed), five = L.pickFive(MEMBERS, counts, rng), crew = L.pickCrew(MEMBERS, counts, rng);
  five.forEach(x => counts[x.id] = (counts[x.id] || 0) + 1);
  const m = M.create({ lineup: five.map(x => x.id), crew: crew.map(x => x.id), rng });
  const pl = player(kind, rng), hcAt = {}, info = { nudge: 0, real: 0, slot: [0, 0, 0, 0, 0], over: 0, out: 0, up: [0, 0, 0, 0, 0], at: [0, 0, 0, 0, 0], runs: [] };   // up・at：連続の各段階（2〜4）に上がった回数・各段階にいた時間、runs：途切れるまでの連続の回数
  let now = 0;
  for (let half = 1; half <= 2; half++) {
    if (half === 2) {
      const subs = L.pickSubs(five, MEMBERS, counts, rng);
      subs.forEach(s => { five[s.slot] = s.in; counts[s.in.id] = (counts[s.in.id] || 0) + 1; });
      m.nextHalf(five.map(x => x.id));
    }
    m.startHalf(half);
    let guard = 0;
    while (m.phase !== "done" && guard++ < 60 * 180) {
      pl(m, now); now += FRAME; info.real += FRAME;
      m.update(FRAME).forEach(e => {
        if (e.t === "streakup") info.up[e.stage]++;
        if (e.t === "streakend") info.runs.push(e.n);
        if (e.t === "nudge") info.nudge++;
        if (e.t === "post") info.slot[e.slot]++;
        if (e.t === "hc" && e.up) hcAt[e.up.level] = L.elapsed(m.half, m.time) / 1000;
      });
      m.world.balls.forEach(b => { if (b.x < 0 || b.x > 400 || b.y < 0) info.out++; });
      if (m.phase === "over") info.over += FRAME;
      info.at[m.streak.stage] += FRAME;
    }
    info.runs.push(m.streak.n);
    if (guard >= 60 * 180) throw new Error("終わらない試合 " + kind + seed);
  }
  return { score: m.score.score, c: m.score.counts, hits: m.score.hits, hc: m.score.hc, hcAt, info, tl: m.timeline };
}
function run(kind, n, seed0) {
  const counts = {}, r = [];
  for (let i = 0; i < n; i++) r.push(playMatch(kind, seed0 + i * 7919, counts));
  return r;
}
const avg = a => a.reduce((x, y) => x + y, 0) / Math.max(1, a.length);
const q = (a, p) => a.slice().sort((x, y) => x - y)[Math.min(a.length - 1, Math.floor(a.length * p))];

if (require.main === module) {
  const n = +process.argv[2] || 200, out = {};
  for (const k of (process.env.KINDS || "ABC").split("")) {
    const r = run(k, n, 1000), sc = r.map(x => x.score), f = key => avg(r.map(x => x.c[key])).toFixed(2);
    const lv = r.map(x => L.hcStep(x.hc).level), dist = [0, 1, 2, 3].map(l => Math.round(lv.filter(x => x === l).length / n * 100));
    const at = [1, 2, 3].map(l => { const a = r.map(x => x.hcAt[l]).filter(x => x !== undefined); return a.length ? avg(a).toFixed(0) + "s" : "-"; });
    const shots = r.map(x => x.c.two + x.c.three + x.c.dunk);
    const top = r.map(x => { const v = Object.values(x.hits).sort((a, b) => b - a); return v[0] / v.reduce((a, b) => a + b, 0); });
    out[k] = { 平均: Math.round(avg(sc)), "10%": q(sc, .1), 中央: q(sc, .5), "90%": q(sc, .9), 最高: Math.max(...sc),
      ポスト: f("posts"), "ポスト10-90%": q(r.map(x => x.c.posts), .1) + "-" + q(r.map(x => x.c.posts), .9),
      "PG/SG/SF/PF/C": [0, 1, 2, 3, 4].map(i => avg(r.map(x => x.info.slot[i])).toFixed(0)).join("/"), MVPの割合: (avg(top) * 100).toFixed(0) + "%",
      シュート: avg(shots).toFixed(2), "2P": f("two"), "3P": f("three"), DUNK: f("dunk"), シュート0本: Math.round(shots.filter(x => !x).length / n * 100) + "%",
      ALLFIVE: f("allfive"), FAST: f("fast"), CHEER: f("cheer"), ブースト: f("boost"), 最長パス: f("maxPass"),
      "HC回数": f("hc"), "HC ×1/1.2/1.5/2.0 %": dist.join("/"), HC到達: at.join("/"),
      落とした: f("drain"), ターンオーバー: f("turnover"), やり直し: f("retry"), バルト: f("balto"), 弾き直し: avg(r.map(x => x.info.nudge)).toFixed(2), 台の外: r.reduce((a, x) => a + x.info.out, 0),
      実時間: (avg(r.map(x => x.info.real)) / 1000).toFixed(0) + "s", 終了後: (avg(r.map(x => x.info.over)) / 2000).toFixed(1) + "s",
      "光/炎/虹の回数": [2, 3, 4].map(i => avg(r.map(x => x.info.up[i])).toFixed(1)).join("/"), "虹0回の試合": Math.round(r.filter(x => !x.info.up[4]).length / n * 100) + "%",
      "ふつう/光/炎/虹 %": [1, 2, 3, 4].map(i => (avg(r.map(x => x.info.at[i] / x.info.real)) * 100).toFixed(0)).join("/") };
  }
  if (process.argv[3] === "json") console.log(JSON.stringify(out)); else {
    Object.keys(out[Object.keys(out)[0]]).forEach(key => console.log(key.padEnd(22, " "), Object.keys(out).map(k => String(out[k][key]).padStart(14)).join("")));
    if (out.A && out.B && out.C) console.log("C/B", (out.C.平均 / out.B.平均).toFixed(2), " A/B", (out.A.平均 / out.B.平均).toFixed(2));
  }
}
module.exports = { run, playMatch, player };
