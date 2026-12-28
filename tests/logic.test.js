// node tests/logic.test.js ：得点・MVP・出場メンバー・自己ベストの比較・時計
"use strict";
var L = require("../js/logic.js"), H = require("./helper.js"), t = H.t, ok = H.ok, eq = H.eq, MEMBERS = H.members();
var LINE = ["pg", "sg", "sf", "pf", "c"], CREW = ["c1", "c2", "c3"];
function S() { return L.newScore(LINE, CREW); }

console.log("選手ポスト・パス回し");
t("ちがう選手に続けて当たると 100→110→120…、最大 2.0 倍", function () {
  var s = S(), a = []; for (var i = 0; i < 4; i++) a.push(L.hitPost(s, i).pts);
  eq(a, [100, 110, 120, 130]); eq(L.passMult(11), 2); eq(L.passMult(40), 2);
});
t("同じ選手に続けて当たるとコンボはそのまま（増えも切れもしない）", function () {
  var s = S(); L.hitPost(s, 0); L.hitPost(s, 1); var e = L.hitPost(s, 1); eq(e.pts, 110); eq(s.pass, 2); eq(L.hitPost(s, 2).pts, 120);
});
t("5 人全員で ALL FIVE +2,000、そのあとは数え直し", function () {
  var s = S(), e; for (var i = 0; i < 5; i++) e = L.hitPost(s, i);
  eq(e.five, 2000); eq(s.score, 100 + 110 + 120 + 130 + 140 + 2000); eq(s.five.filter(Boolean).length, 0); eq(s.counts.allfive, 1);
});
t("ターンオーバーでパス回しは切れるが、ALL FIVE・的・レーン・HC・得点は残る", function () {
  var s = S(); L.hitPost(s, 0); L.hitPost(s, 1); L.hitTarget(s, 2); L.passLane(s, 0); L.hitHC(s); var sc = s.score; L.turnover(s);
  eq([s.pass, s.score, s.hc, s.counts.turnover], [0, sc, 1, 1]); eq(s.five, [true, true, false, false, false]); ok(s.targets[2] && s.lanes[0]); eq(L.hitPost(s, 1).pts, 100);
});
console.log("シュート・的・レーン");
t("2P・3P・DUNK の得点と、直前の選手へのアシスト（ヒット +3）", function () {
  var s = S(); L.hitPost(s, 3); eq(L.shot(s, "two", 3).pts, 2000); eq(L.shot(s, "three", null).pts, 3000); eq(L.shot(s, "dunk", 3).pts, 5000);
  eq(s.hits.pf, 7); eq([s.counts.two, s.counts.three, s.counts.dunk, s.counts.assist], [1, 1, 1, 2]);
});
t("V・I・K・E・S を全部倒すと FAST BREAK 15 秒、終わると的が起きる。倒れた的は 0 点", function () {
  var s = S(); for (var i = 0; i < 4; i++) eq(L.hitTarget(s, i).fast, false); eq(L.hitTarget(s, 1), null);
  eq(L.hitTarget(s, 4).fast, true); eq(s.score, 1500); eq(s.fast, 15000);
  eq(L.tickScore(s, 14000), []); eq(L.tickScore(s, 1000), ["fast"]); eq(s.targets.some(Boolean), false);
});
t("応援レーン 3 本で CHEER TIME、10 秒間ポストだけ 2 倍", function () {
  var s = S(); L.passLane(s, 0); L.passLane(s, 0); L.passLane(s, 1); eq(L.passLane(s, 2).cheer, true); eq(s.score, 2000);
  eq(L.hitPost(s, 0).pts, 200); eq(L.shot(s, "two", null).pts, 2000); L.tickScore(s, 10000); eq(L.hitPost(s, 0).pts, 100);
});
console.log("HC の作戦・ブースト");
t("HC 3・6・9 回で ×1.2・×1.5・×2.0。上がるのは次の得点から", function () {
  var s = S(), up = []; for (var i = 0; i < 9; i++) { var e = L.hitHC(s); if (e.up) up.push([e.n, e.up.mult]); if (i === 2) { eq(e.pts, 500); eq(L.shot(s, "two", null).pts, 2400); } }
  eq(up, [[3, 1.2], [6, 1.5], [9, 2]]); eq(L.hitHC(s).up, null);
});
t("ブーストと HC の倍率は足し算（×2.0＋2 倍＝×3.0）", function () { eq([L.boostMult(1, true), L.boostMult(1.2, true), L.boostMult(2, true), L.boostMult(1.5, false)], [2, 2.2, 3, 1.5]); });
t("ゲージ満タンでブースト 8 秒、終わると 0 から。時間切れのあとは始まらない", function () {
  var s = S(); s.gauge = L.P.GAUGE_MAX - 1; eq(L.hitPost(s, 0).boost, true); eq(s.boost, 8000); eq(L.hitPost(s, 1).pts, 220);
  eq(L.tickScore(s, 8000), ["boost"]); eq(s.gauge, 0);
  s = S(); s.over = true; s.gauge = L.P.GAUGE_MAX - 1; eq(L.hitPost(s, 0).boost, false); eq(L.shot(s, "two", null).buzzer, true);
});
t("後半へ：交代した選手に当たる・パス回しは数え直し・HC の回数は続く", function () {
  var s = S(); L.hitPost(s, 0); L.hitHC(s); L.nextHalf(s, ["new", "sg", "sf", "pf", "c"]); eq(L.hitPost(s, 0).id, "new"); eq([s.pass, s.hc, s.hits2["new"], s.hits.pg], [1, 1, 1, 1]);
});
console.log("MVP");
t("いちばん多く当たった選手。同数なら後半が多いほう。HC・クルー・0 回は選ばれない", function () {
  var s = S(); eq(L.pickMvp(s, LINE), null);
  L.hitPost(s, 0); L.hitPost(s, 0); L.hitPost(s, 1); s.half = 2; L.hitPost(s, 1); for (var i = 0; i < 9; i++) { L.hitHC(s); L.passLane(s, 0); }
  eq(L.pickMvp(s, LINE).id, "sg"); L.shot(s, "two", 4); eq(L.pickMvp(s, LINE), L.ranking(s, LINE)[0]); eq(L.pickMvp(s, LINE).id, "c"); eq(L.ranking(s, LINE.concat(["pg"])).length, 5);
});
console.log("出場メンバー");
var byId = {}; MEMBERS.forEach(function (m) { byId[m.id] = m; });
t("2,000 試合：inGame=false は出ない・5 人は別々の選手・各自のできるポジション・クルー 3 人・交代 2 人", function () {
  var rng = L.rng(11), c = {};
  for (var i = 0; i < 2000; i++) {
    var five = L.pickFive(MEMBERS, c, rng), crew = L.pickCrew(MEMBERS, c, rng), ids = {};
    eq(five.length, 5); eq(crew.length, 3);
    five.forEach(function (m, k) { ok(m.type === "player" && m.inGame !== false); ok(L.canPlay(m, L.POSITIONS[k]), m.name + " は " + L.POSITIONS[k] + " でない"); ids[m.id] = 1; });
    crew.forEach(function (m) { ok(m.type === "crew" && m.inGame !== false); ids[m.id] = 1; }); eq(Object.keys(ids).length, 8);
    five.concat(crew).forEach(function (m) { c[m.id] = (c[m.id] || 0) + 1; });
    var subs = L.pickSubs(five, MEMBERS, c, rng); eq(subs.length, 2); ok(subs[0].in !== subs[1].in && subs[0].slot !== subs[1].slot);
    subs.forEach(function (s) { ok(five.indexOf(s.in) < 0 && s.in.inGame !== false && s.in.type === "player" && L.canPlay(s.in, L.POSITIONS[s.slot])); c[s.in.id] = (c[s.in.id] || 0) + 1; });
  }
  var n = MEMBERS.filter(function (m) { return m.type === "player" && m.inGame !== false; }).map(function (m) { return c[m.id] || 0; });
  console.log("      選手ごとの出場（2,000 試合・交代込み） 最少 " + Math.min.apply(null, n) + " 最多 " + Math.max.apply(null, n)); ok(Math.min.apply(null, n) > 0);
});
t("はじめの 4 試合で、選手全員が 1 回は出る（出場の少ない人から選ぶ）", function () {
  for (var k = 1; k <= 30; k++) {
    var rng = L.rng(k), c = {};
    for (var i = 0; i < 4; i++) { var f = L.pickFive(MEMBERS, c, rng); f.forEach(function (m) { c[m.id] = (c[m.id] || 0) + 1; }); L.pickSubs(f, MEMBERS, c, rng).forEach(function (s) { c[s.in.id] = (c[s.in.id] || 0) + 1; }); }
    eq(MEMBERS.filter(function (m) { return m.type === "player" && m.inGame !== false && !c[m.id]; }).map(function (m) { return m.name; }), []);
  }
});
t("クイズ：写真から名前を当てる 3 択は、名前の書き方（カタカナだけ／漢字まじり）が正解と同じ選手だけが並ぶ", function () {
  var rng = L.rng(7), all = MEMBERS, players = L.gameMembers(all).filter(function (m) { return m.type === "player"; }), style = {};
  players.forEach(function (m) { style[m.name] = L.nameStyle(m); });
  ok(players.filter(function (m) { return L.nameStyle(m) === "kana"; }).length >= 3 && players.filter(function (m) { return L.nameStyle(m) === "other"; }).length >= 3, "どちらの書き方も 3 人以上いる");
  ok(L.nameStyle({ name: "マット・ハームス" }) === "kana" && L.nameStyle({ name: "伊久江 ロイ英輝" }) === "other" && L.nameStyle({ name: "林 瑛司" }) === "other" && L.nameStyle({ name: "YUI" }) === "other");
  players.forEach(function (m) {
    for (var i = 0; i < 40; i++) {
      var q = L.makeQuiz(m, all, rng, "face2name");
      ok(q.choices.length === 3 && q.choices[q.answer] === m.name, "3 択・正解の位置");
      ok(q.choices.every(function (c) { return style[c] === style[m.name]; }), m.name + " の選択肢に書き方のちがう名前: " + q.choices.join("/"));
    }
  });
});
t("クイズ：正解は 1 つ・選択肢は 3 つで重ならない・対象外の人は出ない", function () {
  var rng = L.rng(4), bad = MEMBERS.filter(function (m) { return m.inGame === false; }).map(function (m) { return m.name; });
  L.gameMembers(MEMBERS).filter(function (m) { return m.type === "player" || m.type === "crew"; }).forEach(function (m) {
    for (var i = 0; i < 40; i++) { var q = L.makeQuiz(m, MEMBERS, rng); eq(q.choices.length, 3); eq(q.choices.filter(function (c, k) { return q.choices.indexOf(c) !== k; }).length, 0); ok(!q.choices.some(function (c) { return bad.indexOf(c) >= 0; }), "対象外の人が選択肢に"); }
  });
});
console.log("自己ベスト・時計・称号");
t("自己ベストとの比較：初回・ペース・更新", function () {
  eq(L.compareBest(100, 0, null, 1000).mode, L.compareBest(0, 0, null, 0).mode);
  var tl = []; for (var i = 1; i <= 48; i++) tl.push(i * 1000);
  ok(L.validTimeline(tl, 48000)); ok(!L.validTimeline(tl.slice(1), 48000));
  eq(L.paceAt(48000, tl, 24000), 24000); var c = L.compareBest(26000, 48000, tl, 24000); eq(c.pace, 24000); eq(c.diff, 2000);
  var st = { stage: 0, plus: 0 }; ok(!L.nextBestCue(st, 10, 0)); var q = L.nextBestCue({ stage: 0, plus: 0 }, 60001, 60000); eq(q.id, "record");
});
t("時計はブースト中とやり直し中に止まる・残り 3 秒から 3,2,1", function () {
  eq(L.stepTime(1000, 100, true), 1000); eq(L.stepTime(50, 100, false), 0);
  eq([3001, 3000, 2000, 1999, 1, 0].map(L.countdown), [0, 3, 2, 2, 1, 0]);
});
t("称号：条件を満たしたものだけもらえる・全部の id が一覧にある", function () {
  var st = { plays: 1, best: 0, maxHits: 0, maxShots: 0, maxPass: 0, maxFive: 0, maxThree: 0, maxHc: 0, dunks: 0, fasts: 0, cheers: 0, boosts: 0, quizCorrect: 0 }, ids = L.TITLES.map(function (x) { return x.id; });
  var few = L.evalTitles({ stats: st, cards: {}, mvp: {} }, MEMBERS), full = {}, cards = {}, mvp = {};
  Object.keys(st).forEach(function (k) { full[k] = 1e9; }); L.gameMembers(MEMBERS).forEach(function (m) { cards[m.id] = { met: true, exp: 9999 }; mvp[m.id] = 3; });
  var all = L.evalTitles({ stats: full, cards: cards, mvp: mvp }, MEMBERS); ok(few.length <= 2, few.join()); eq(all.slice().sort(), ids.slice().sort());
});
t("LED：カンマは下の点としっぽ、ハイフンは中央の横棒だけ。どの文字も高さは同じ", function () {
  function on(ch) { return L.ledGlyph(ch, 1, 3).dots.filter(function (d) { return d.on; }).map(function (d) { return [d.r, d.c]; }); }
  eq(on(","), [[7, 1], [8, 0]]); eq(on("-"), [[4, 1], [4, 2], [4, 3]]);
  eq(["0", ",", "-", " "].map(function (ch) { return L.ledGlyph(ch, 2, 4).h; }), [14, 14, 14, 14]);
});
H.done();
