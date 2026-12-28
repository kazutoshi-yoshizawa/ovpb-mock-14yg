/* 得点・試合のルール（DOM に頼らない）。ブラウザでは window.Logic、node では module.exports。
 * 乱数・カード・クイズ・自己ベスト比較・LED の数字は、パズル「つなげて！」の logic.js から写したもの。 */
(function (root) {
  "use strict";
  var L = {};

  /* ---------- 得点の数値（ここだけ直せば変わる。バランスは tests/sim.js で確かめる） ---------- */
  L.P = {
    POST: 100, PASS_STEP: 0.1, PASS_MAX: 2,          // 選手ポスト・パス回し
    ALL_FIVE: 2000,
    SHOT: { two: 2000, three: 3000, dunk: 5000 },
    ASSIST_HITS: 3,
    TARGET: 300, LANE: 500, HC: 500,
    FAST_MS: 15000, FAST_BALLS: 3,                   // FAST BREAK（速攻）
    CHEER_MS: 10000, CHEER_MULT: 2,                  // CHEER TIME：選手ポストの得点
    BOOST_MS: 8000,
    GAUGE_MAX: 70,                                   // ブーストゲージ（下の数だけたまる）
    GAUGE: { post: 1, target: 1, lane: 2, hc: 2, shot: 5, allfive: 8 },
    BALTO_PER_HALF: 2,
    RETRY_MS: 5000,                                  // 打ち出してこの時間内に落ちたら「やり直し」
    EXP: { post: 1, lane: 3, hc: 2, balto: 5 }       // カードの経験値（1 回あたり）
  };
  L.LEVEL_EXP = [0, 20, 60, 150, 300]; // レベル 1〜5 に必要な経験値
  L.HC_ID = "s1";
  L.BALTO_ID = "m1";
  L.HC_STEPS = [             // その試合で HC のターゲットに当てた回数 → それ以降の得点の倍率
    { at: 3, mult: 1.2, call: "COACH'S CALL!" },
    { at: 6, mult: 1.5, call: "GAME PLAN!" },
    { at: 9, mult: 2, call: "MASTER PLAN!" }
  ];
  L.QUIZ_BONUS = 1000;       // ハーフタイムクイズの正解（倍率は掛けない）
  L.SHOT_NAMES = { two: "2 POINT!", three: "3 POINT!", dunk: "DUNK!" };
  L.VIKES = ["V", "I", "K", "E", "S"];

  /* ---------- 乱数 ---------- */
  L.rng = function (seed) {
    var s = (seed === undefined ? (Date.now() ^ (Math.random() * 1e9)) : seed) >>> 0;
    return function () {
      s = (s + 0x6D2B79F5) >>> 0;
      var t = s;
      t = Math.imul(t ^ (t >>> 15), t | 1);
      t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  };
  function ri(rng, n) { return Math.floor(rng() * n); }
  L.shuffleArray = function (arr, rng) {
    for (var i = arr.length - 1; i > 0; i--) {
      var j = ri(rng, i + 1); var t = arr[i]; arr[i] = arr[j]; arr[j] = t;
    }
    return arr;
  };

  /* ---------- 得点 ---------- */
  /** 当てた回数 n から、いまの段階。filled／need：次の段階までの、たまった数・あと何回（MAX なら need 0） */
  L.hcStep = function (n) {
    var level = 0;
    L.HC_STEPS.forEach(function (s, i) { if (n >= s.at) level = i + 1; });
    var cur = L.HC_STEPS[level - 1], nx = L.HC_STEPS[level], from = cur ? cur.at : 0;
    return { level: level, mult: cur ? cur.mult : 1, call: cur ? cur.call : null, next: nx ? nx.mult : null,
      need: nx ? nx.at - n : 0, filled: nx ? n - from : 0, span: nx ? nx.at - from : 0 };
  };
  /** HC の倍率とブースト（＋1.0）は、掛け合わせずに足す */
  L.boostMult = function (hcMult, boost) { return hcMult + (boost ? 1 : 0); };
  /** パス回しの倍率：1 人目 ×1、ちがう選手に続けるたびに +0.1、最大 ×2 */
  L.passMult = function (n) { return Math.min(L.P.PASS_MAX, Math.round((1 + L.P.PASS_STEP * Math.max(0, n - 1)) * 10) / 10); };

  /** 1 試合の得点の状態。lineup：コートの 5 人の id（PG・SG・SF・PF・C の順）、crew：応援レーンの 3 人の id */
  L.newScore = function (lineup, crew) {
    return {
      lineup: lineup.slice(), crew: crew.slice(), half: 1, score: 0,
      last: null, pass: 0, five: [false, false, false, false, false],
      targets: [false, false, false, false, false], lanes: [false, false, false],
      hc: 0, gauge: 0, boost: 0, cheer: 0, fast: 0,          // boost・cheer・fast は残り時間（ms）
      hits: {}, hits2: {}, expGain: {},                       // hits：ヒット数（アシスト込み）、hits2：うち後半
      counts: { posts: 0, two: 0, three: 0, dunk: 0, allfive: 0, fast: 0, cheer: 0, boost: 0, balto: 0, turnover: 0, retry: 0, drain: 0, assist: 0, maxPass: 0, hc: 0, target: 0, lane: 0 },
      over: false                                             // 時間切れのあと（ブースト・速攻は始まらない）
    };
  };
  /** 得点を足す。HC の倍率＋ブーストがかかる。10 点単位。足した点を返す */
  function add(s, base) {
    var pts = Math.round(base * L.boostMult(L.hcStep(s.hc).mult, s.boost > 0) / 10) * 10;
    s.score += pts;
    return pts;
  }
  function exp(s, id, n) { s.expGain[id] = (s.expGain[id] || 0) + n; }
  function hit(s, id, n) {
    s.hits[id] = (s.hits[id] || 0) + n;
    if (s.half === 2) s.hits2[id] = (s.hits2[id] || 0) + n;
    exp(s, id, n * L.P.EXP.post);
  }
  /** ゲージをためる。満タンになったらブースト開始（true を返す） */
  function gauge(s, kind) {
    if (s.boost > 0) return false;
    s.gauge = Math.min(L.P.GAUGE_MAX, s.gauge + L.P.GAUGE[kind]);
    if (s.gauge < L.P.GAUGE_MAX || s.over) return false;
    s.boost = L.P.BOOST_MS; s.counts.boost++;
    return true;
  }
  /** 選手ポスト（slot 0〜4）に当たった */
  L.hitPost = function (s, slot) {
    var id = s.lineup[slot], passed = s.last !== slot;
    if (passed) { s.pass++; s.last = slot; s.counts.maxPass = Math.max(s.counts.maxPass, s.pass); }
    var pts = add(s, L.P.POST * L.passMult(s.pass) * (s.cheer > 0 ? L.P.CHEER_MULT : 1));
    hit(s, id, 1); s.counts.posts++;
    var ev = { t: "post", slot: slot, id: id, pts: pts, pass: s.pass, passed: passed, five: null, boost: false };
    s.five[slot] = true;
    ev.boost = gauge(s, "post");
    if (s.five.every(Boolean)) {
      s.five = [false, false, false, false, false]; s.counts.allfive++;
      ev.five = add(s, L.P.ALL_FIVE);
      ev.boost = gauge(s, "allfive") || ev.boost;
    }
    return ev;
  };
  /** シュート。kind：two／three／dunk、assist：直前に当たった選手の slot（いなければ null） */
  L.shot = function (s, kind, assist) {
    var pts = add(s, L.P.SHOT[kind]);
    s.counts[kind]++;
    if (assist != null) { hit(s, s.lineup[assist], L.P.ASSIST_HITS); s.counts.assist++; }
    return { t: "shot", kind: kind, pts: pts, assist: assist == null ? null : assist, boost: gauge(s, "shot"), buzzer: s.over };
  };
  /** V・I・K・E・S の的。もう倒れていれば null */
  L.hitTarget = function (s, i) {
    if (s.targets[i]) return null;
    s.targets[i] = true; s.counts.target++;
    var ev = { t: "target", i: i, pts: add(s, L.P.TARGET), boost: gauge(s, "target"), fast: false };
    if (s.targets.every(Boolean)) {
      if (s.over) return ev;
      s.fast = L.P.FAST_MS; s.counts.fast++; ev.fast = true;   // 的は FAST BREAK が終わったら起きあがる
    }
    return ev;
  };
  /** 応援レーン。点いているレーンをもう一度通っても点は入る（点灯はそのまま） */
  L.passLane = function (s, i) {
    s.counts.lane++; exp(s, s.crew[i], L.P.EXP.lane);
    var isNew = !s.lanes[i], ev = { t: "lane", i: i, id: s.crew[i], pts: add(s, L.P.LANE), isNew: isNew, cheer: false, boost: gauge(s, "lane") };
    s.lanes[i] = true;
    if (s.lanes.every(Boolean)) { s.lanes = [false, false, false]; s.cheer = L.P.CHEER_MS; s.counts.cheer++; ev.cheer = true; }
    return ev;
  };
  /** 金色の HC ターゲット。倍率は次の得点から上がる */
  L.hitHC = function (s) {
    var before = L.hcStep(s.hc), pts = add(s, L.P.HC);
    s.hc++; s.counts.hc++; exp(s, L.HC_ID, L.P.EXP.hc);
    var after = L.hcStep(s.hc);
    return { t: "hc", n: s.hc, pts: pts, up: after.level > before.level ? after : null, boost: gauge(s, "hc") };
  };
  L.baltoSave = function (s) { s.counts.balto++; exp(s, L.BALTO_ID, L.P.EXP.balto); return { t: "balto" }; };
  /** ボールを全部落とした：パス回しは数え直し（ALL FIVE・的・レーン・HC の進み具合は残る） */
  L.turnover = function (s) { s.pass = 0; s.last = null; s.counts.turnover++; return { t: "turnover" }; };
  /** ブースト・CHEER TIME・FAST BREAK の残り時間を進める。終わったものの名前を返す */
  L.tickScore = function (s, dt) {
    var ended = [];
    ["boost", "cheer", "fast"].forEach(function (k) {
      if (s[k] <= 0) return;
      s[k] = Math.max(0, s[k] - dt);
      if (s[k] > 0) return;
      ended.push(k);
      if (k === "boost") s.gauge = 0;
      if (k === "fast") s.targets = [false, false, false, false, false];
    });
    return ended;
  };
  /** 後半へ：メンバーを入れかえ、パス回しと ALL FIVE は数え直し */
  L.nextHalf = function (s, lineup) {
    s.half = 2; s.lineup = lineup.slice(); s.last = null; s.pass = 0; s.five = [false, false, false, false, false];
    s.boost = 0; s.cheer = 0; s.over = false;
    if (s.fast > 0) { s.fast = 0; s.targets = [false, false, false, false, false]; }
    if (s.targets.every(Boolean)) s.targets = [false, false, false, false, false];
    if (s.gauge >= L.P.GAUGE_MAX) s.gauge = L.P.GAUGE_MAX - 1;
  };
  /** MVP 争い：ヒット数の多い順（同数なら後半のヒットが多いほう、それも同じなら出場順）。[{ id, n }] */
  L.ranking = function (s, ids) {
    var seen = {};
    return ids.filter(function (id) { if (seen[id]) return false; seen[id] = true; return true; })
      .map(function (id, i) { return { id: id, n: s.hits[id] || 0, n2: s.hits2[id] || 0, i: i }; })
      .sort(function (a, b) { return b.n - a.n || b.n2 - a.n2 || a.i - b.i; });
  };
  /** 1 回も当たっていなければ null */
  L.pickMvp = function (s, ids) { var r = L.ranking(s, ids)[0]; return r && r.n > 0 ? r : null; };

  /* ---------- カード ---------- */
  L.levelFromExp = function (exp) {
    var lv = 1;
    for (var i = 0; i < L.LEVEL_EXP.length; i++) if (exp >= L.LEVEL_EXP[i]) lv = i + 1;
    return lv;
  };
  L.nextLevelExp = function (exp) {
    for (var i = 0; i < L.LEVEL_EXP.length; i++) if (exp < L.LEVEL_EXP[i]) return L.LEVEL_EXP[i];
    return null;
  };

  /* ---------- 出る人 ---------- */
  function leastFirst(list, counts, rng) {
    return list.map(function (m) { return { m: m, k: (counts[m.id] || 0) + rng() * 0.9 }; })
      .sort(function (a, b) { return a.k - b.k; })
      .map(function (x) { return x.m; });
  }
  L.FX_SCREEN_BUDGET = 220;   // 画面全体の紙ふぶきの上限
  L.FX_PARTICLE_BUDGET = 160; // 台の上の粒の上限
  /** ゲームに出す人だけ（inGame が false の人はどこにも出さない） */
  L.gameMembers = function (members) { return members.filter(function (m) { return m.inGame !== false; }); };
  L.isCrew = function (m) { return m.type === "crew"; };

  L.isCoach = function (m) { return !!m && m.id === L.HC_ID; };

  /* ---------- 出場メンバー ---------- */
  L.POSITIONS = ["PG", "SG", "SF", "PF", "C"];     // slot 0〜4
  L.POS_NAMES = { PG: "ポイントガード", SG: "シューティングガード", SF: "スモールフォワード", PF: "パワーフォワード", C: "センター" };
  L.canPlay = function (m, pos) { return String(m.position || "").split("/").indexOf(pos) >= 0; };
  /** コートの 5 人（PG・SG・SF・PF・C の順）：それぞれのポジションができる人の中から、出場回数の合計がいちばん少ない組み合わせ */
  L.pickFive = function (members, counts, rng) {
    var players = L.gameMembers(members).filter(function (m) { return m.type === "player"; });
    var cost = {};
    players.forEach(function (m) { cost[m.id] = (counts[m.id] || 0) + rng() * 0.9; });
    var pools = L.POSITIONS.map(function (pos) { return players.filter(function (m) { return L.canPlay(m, pos); }); });
    var best = null, bestC = Infinity;
    (function rec(i, used, c) {
      if (c >= bestC) return;
      if (i === 5) { best = used.slice(); bestC = c; return; }
      pools[i].forEach(function (m) { if (used.indexOf(m) < 0) rec(i + 1, used.concat([m]), c + cost[m.id]); });
    })(0, [], 0);
    return best || L.shuffleArray(players.slice(), rng).slice(0, 5);   // データが足りないとき
  };
  L.pickCrew = function (members, counts, rng) {
    return L.shuffleArray(leastFirst(L.gameMembers(members).filter(L.isCrew), counts, rng).slice(0, 3), rng);
  };
  /** ハーフタイムで 2 人交代。同じポジションができる、まだ出ていない選手から（あまり出ていない人を優先） */
  L.pickSubs = function (lineup, members, counts, rng) {
    var used = {}, subs = [];
    lineup.forEach(function (m) { used[m.id] = true; });
    var players = L.gameMembers(members).filter(function (m) { return m.type === "player"; });
    for (var n = 0; n < 2; n++) {
      var cand = [];
      lineup.forEach(function (out, slot) {
        if (subs.some(function (s) { return s.slot === slot; })) return;
        players.forEach(function (m) {
          if (!used[m.id] && L.canPlay(m, L.POSITIONS[slot])) cand.push({ slot: slot, out: out, in: m, k: (counts[m.id] || 0) + rng() * 0.9 });
        });
      });
      if (!cand.length) break;
      cand.sort(function (a, b) { return a.k - b.k; });
      used[cand[0].in.id] = true;
      subs.push({ slot: cand[0].slot, out: cand[0].out, in: cand[0].in });
    }
    return subs.sort(function (a, b) { return a.slot - b.slot; });
  };

  /* ---------- 役職の短い札 ---------- */
  L.shortRole = function (m) {
    if (m.type === "mascot") return "マスコット";
    if (m.type === "crew") return "クルー";
    var r = m.role || "";
    if (/ゼネラルマネージャー|GM/.test(r)) return "GM";
    if (/^ヘッドコーチ/.test(r)) return "HC";
    if (/アシスタントヘッドコーチ|アシスタントコーチ/.test(r)) return "AC";
    if (/ストレングス|コンディショニング/.test(r)) return "S&C";
    if (/通訳/.test(r)) return "通訳";
    if (/トレーナー/.test(r)) return "AT";
    if (/マネージャー/.test(r)) return "MG";
    if (/コーチ/.test(r)) return "コーチ";
    return r.slice(0, 4);
  };
  /** コマの札の文字 */
  L.tagText = function (m) { return m.type === "player" ? "#" + m.number : L.shortRole(m); };

  /* ---------- クイズ ---------- */
  /**
   * kind: "face2name"（写真→名前）/ "name2number"（名前→背番号）/ "role"（写真と名前→役職）
   * 返り値 { kind, member, question, choices:[文字], answer: index }
   */
  /** 名前の書き方：カタカナ（と「・」や空白）だけなら "kana"、それ以外（漢字まじり・英字）は "other"。クイズの選択肢をそろえるのに使う */
  L.nameStyle = function (m) { return /^[\u30A0-\u30FF\s]+$/.test(m.name || "") ? "kana" : "other"; };
  L.makeQuiz = function (member, members, rng, kind) {
    var pool, label, question;
    if (!kind) {
      kind = member.type === "player" && rng() < 0.5 ? "name2number" : "face2name";
    }
    members = L.gameMembers(members);
    if (kind === "name2number") {
      pool = members.filter(function (m) { return m.type === "player" && m.id !== member.id; });
      label = function (m) { return "#" + m.number; };
      question = "この選手の背番号は？";
    } else if (kind === "role") {
      pool = members.filter(function (m) { return m.type === "staff" && m.role !== member.role; });
      label = function (m) { return m.role; };
      question = "この人の役職は？";
    } else if (member.type === "player" || member.type === "crew") {
      // 選手はほかの選手、クルーはほかのクルーの名前から
      pool = members.filter(function (m) { return m.id !== member.id && m.type === member.type; });
      // 写真の人と名前の書き方（カタカナだけ／漢字まじり）が同じ人だけを並べる。名前の書き方だけで答えが分かってしまわないように（2026-12-28）
      var alike = pool.filter(function (m) { return L.nameStyle(m) === L.nameStyle(member); });
      if (alike.length >= 2) pool = alike;
      label = function (m) { return m.name; };
      question = "この人はだれ？";
    } else {
      // ヘッドコーチ・バルト：おたがいの名前を先に、足りない分は選手の名前から（クルーの英字名は混ぜない）
      var others = members.filter(function (m) { return m.id !== member.id && m.type !== "player" && m.type !== "crew"; });
      var players = L.shuffleArray(members.filter(function (m) { return m.type === "player"; }), rng);
      players = players.filter(function (m) { return L.nameStyle(m) === L.nameStyle(member); }).concat(players.filter(function (m) { return L.nameStyle(m) !== L.nameStyle(member); }));   // 名前の書き方が同じ選手を先に
      pool = others.concat(players);
      label = function (m) { return m.name; };
      question = "この人はだれ？";
      var ans = label(member), seen0 = {}, wrong0 = [];
      seen0[ans] = true;
      pool.forEach(function (m) { var t = label(m); if (wrong0.length < 2 && !seen0[t]) { seen0[t] = true; wrong0.push(t); } });
      var ch0 = L.shuffleArray([ans].concat(wrong0), rng);
      return { kind: kind, member: member, question: question, choices: ch0, answer: ch0.indexOf(ans) };
    }
    var answerText = label(member);
    var seen = {}; seen[answerText] = true;
    var wrong = [];
    L.shuffleArray(pool.slice(), rng).forEach(function (m) {
      var t = label(m);
      if (wrong.length < 2 && !seen[t]) { seen[t] = true; wrong.push(t); }
    });
    var choices = L.shuffleArray([answerText].concat(wrong), rng);
    return { kind: kind, member: member, question: question, choices: choices, answer: choices.indexOf(answerText) };
  };

  /* ---------- 時計と、自己ベストとの比較 ----------
   * 「ゲーム内の時間」は前半 24 秒＋後半 24 秒（バスケのショットクロックと同じ）。ブースト中は止まる。
   * 進み方（timeline）は、1 秒進むごとの得点 48 個。[0]＝1 秒後、[23]＝前半終了、[47]＝試合終了の得点。
   */
  L.HALF_MS = 24000;
  L.PLUS_STEP = 5000;        // 自己ベスト更新後の合図の間隔（点）
  L.TIMELINE_LEN = 48;
  /** 残り時間を進める。stopped（ブースト中）なら進まない */
  L.stepTime = function (time, dt, stopped) { return stopped ? time : Math.max(0, time - dt); };
  /** 試合の始まりからのゲーム内の時間（ms） */
  L.elapsed = function (half, time) { return (half - 1) * L.HALF_MS + (L.HALF_MS - time); };
  /** 進み方に、いまの得点を書き足す（1 秒進んでいなければ何もしない） */
  L.recordTimeline = function (tl, elapsedMs, score) {
    var n = Math.min(L.TIMELINE_LEN, Math.floor(elapsedMs / 1000));
    while (tl.length < n) tl.push(score);
    return tl;
  };
  /** ハーフの終わり：時間切れのあとに落ちてきたボールの得点まで、その秒の値に含める */
  L.closeTimeline = function (tl, half, score) {
    L.recordTimeline(tl, half * L.HALF_MS, score);
    tl[half * L.HALF_MS / 1000 - 1] = score;
    return tl;
  };
  L.validTimeline = function (tl, best) {
    return Array.isArray(tl) && tl.length === L.TIMELINE_LEN && tl[tl.length - 1] === best &&
      tl.every(function (v) { return typeof v === "number" && isFinite(v) && v >= 0; });
  };
  /** 自己ベストのときの、同じ時点の得点。進み方が無ければまっすぐな線で代用。自己ベストが無ければ null */
  L.paceAt = function (best, tl, elapsedMs) {
    if (!(best > 0)) return null;
    var s = Math.max(0, Math.min(L.TIMELINE_LEN, elapsedMs / 1000));
    if (!L.validTimeline(tl, best)) return best * s / L.TIMELINE_LEN;
    var i = Math.floor(s), a = i ? tl[i - 1] : 0, b = i < L.TIMELINE_LEN ? tl[i] : a;
    return a + (b - a) * (s - i);
  };
  /**
   * 自己ベストとの比較。mode：none（自己ベストなし）／chase（まだ届いていない）／over（更新中）
   * toBest：あと何点（更新中は 0）、over：何点超えたか、pace：同じ時点の得点、diff：ペースとの差
   */
  L.compareBest = function (score, best, tl, elapsedMs) {
    if (!(best > 0)) return { mode: "none", toBest: 0, over: 0, pace: null, diff: 0, ratio: 0 };
    var pace = L.paceAt(best, tl, elapsedMs);
    return {
      mode: score > best ? "over" : "chase", toBest: Math.max(0, best - score), over: Math.max(0, score - best),
      pace: pace, diff: Math.round((score - pace) / 10) * 10, ratio: score / best
    };
  };
  /**
   * 近づいた合図。1 試合に各 1 回：half（50%）／near（80%）／close（95%）／record（更新）、そのあと L.PLUS_STEP 点ごとに plus。
   * 一度に何段か進んだときは、いちばん上の合図だけを出す。state は { stage, plus }（最初は { stage: 0, plus: 0 }）を書きかえる。
   */
  L.BEST_CUES = [{ id: "half", at: 0.5 }, { id: "near", at: 0.8 }, { id: "close", at: 0.95 }];
  L.nextBestCue = function (state, score, best) {
    if (!(best > 0)) return null;
    var plus = score > best ? Math.floor((score - best) / L.PLUS_STEP) : 0;
    if (score > best && state.stage < 4) { state.stage = 4; state.plus = plus; return { id: "record", over: score - best }; }
    if (state.stage >= 4) {
      if (plus <= state.plus) return null;
      state.plus = plus; return { id: "plus", n: plus * L.PLUS_STEP };
    }
    var to = 0;
    L.BEST_CUES.forEach(function (c, i) { if (score >= best * c.at) to = i + 1; });
    if (to <= state.stage) return null;
    state.stage = to;
    return { id: L.BEST_CUES[to - 1].id, toBest: best - score };
  };
  /** 残り 3 秒からの数字（3〜1）。出さないときは 0 */
  L.COUNT_FROM = 3;
  L.countdown = function (time) {
    var n = Math.ceil(time / 1000);
    return n >= 1 && n <= L.COUNT_FROM ? n : 0;
  };

  /* ---------- LED の数字（7 セグメントを丸い粒で） ----------
   * a＝上、b＝右上、c＝右下、d＝下、e＝左下、f＝左上、g＝まん中
   */
  L.LED_SEGMENTS = { "0": "abcdef", "1": "bc", "2": "abdeg", "3": "abcdg", "4": "bcfg", "5": "acdfg", "6": "acdefg", "7": "abc", "8": "abcdefg", "9": "abcdfg", "-": "g", " ": "" };
  /**
   * 1 文字ぶんの粒。thick：セグメントの太さ（粒の列の数）、len：セグメントの長さ（粒の数）。
   * 返り値 { w, h, dots: [{ r, c, on }] }（横 len+2×thick、縦 2×len+3×thick。消えている粒も入る）。":" は粒の点 2 つ、"," は下の点としっぽ
   */
  L.ledGlyph = function (ch, thick, len) {
    var t = thick, h = 2 * len + 3 * t, dots = [];
    function block(r0, c0, rows, cols, on) {
      for (var r = 0; r < rows; r++) for (var c = 0; c < cols; c++) dots.push({ r: r0 + r, c: c0 + c, on: on });
    }
    if (ch === ":") {
      var y = t + Math.floor((len - t) / 2);
      block(y, 0, t, t, true); block(h - y - t, 0, t, t, true);
      return { w: t, h: h, dots: dots };
    }
    if (ch === ",") {
      block(h - t - 1, 1, t, t, true); block(h - 1, 0, 1, t, true);   // しっぽを左へずらし、小数点と見分けられるように
      return { w: t + 1, h: h, dots: dots };
    }
    var seg = L.LED_SEGMENTS[ch] || "", right = t + len, mid = t + len, low = mid + t;
    function on(s) { return seg.indexOf(s) >= 0; }
    block(0, t, t, len, on("a")); block(mid, t, t, len, on("g")); block(low + len, t, t, len, on("d"));
    block(t, 0, len, t, on("f")); block(t, right, len, t, on("b"));
    block(low, 0, len, t, on("e")); block(low, right, len, t, on("c"));
    // 縦のセグメントが上下とも点いているときは、あいだのつなぎ目も点ける（2026-12-28）。
    // 「1」が切れた 2 本の点（「:」のよう）に見えず、1 本の棒になる。0・3・4 なども縦の線がつながって読みやすい
    block(mid, 0, t, t, on("e") && on("f")); block(mid, right, t, t, on("b") && on("c"));
    return { w: len + 2 * t, h: h, dots: dots };
  };

  /* ---------- 称号 ---------- */
  L.TITLES = [
    { id: "first", name: "デビュー", desc: "初めての試合をプレイ" },
    { id: "dunk1", name: "はじめての DUNK", desc: "DUNK を決める" },
    { id: "three3", name: "3P シューター", desc: "1試合で 3 POINT を2回決める" },
    { id: "five3", name: "ナイスパスワーク", desc: "1試合で ALL FIVE を3回" },
    { id: "pass30", name: "30パス", desc: "パス回しを30回つなぐ" },
    { id: "fast", name: "速攻", desc: "FAST BREAK を発動" },
    { id: "cheer", name: "大声援", desc: "CHEER TIME を発動" },
    { id: "boost", name: "ブースト", desc: "ブーストを発動" },
    { id: "master", name: "MASTER PLAN", desc: "HC の作戦を ×2.0 まで進める" },
    { id: "score", name: "80,000点", desc: "1試合で80,000点" },
    { id: "plays10", name: "常連ブースター", desc: "10回プレイ" },
    { id: "quiz5", name: "物知り", desc: "クイズに5回正解" },
    { id: "allmet", name: "全員集合", desc: "24人全員のカードを獲得" },
    { id: "crewall", name: "SEIRENES 全員集合", desc: "SEIRENES 全員のカードを獲得" },
    { id: "mvpall", name: "全員が主役", desc: "14選手全員を MVP に" },
    { id: "gold", name: "ゴールドカード", desc: "カードを1枚Lv5に" }
  ];
  L.TITLE_SCORE = 80000;
  /** save と members から、達成している称号 id の一覧 */
  L.evalTitles = function (save, members) {
    members = L.gameMembers(members);
    var st = save.stats || {}, cards = save.cards || {}, mvp = save.mvp || {}, got = [];
    function lv(m) { var c = cards[m.id]; return c && c.met ? L.levelFromExp(c.exp || 0) : 0; }
    function when(ok, id) { if (ok) got.push(id); }
    var players = members.filter(function (m) { return m.type === "player"; }), crew = members.filter(L.isCrew);
    function met(m) { return cards[m.id] && cards[m.id].met; }
    when(st.plays >= 1, "first"); when(st.dunks >= 1, "dunk1"); when(st.maxThree >= 2, "three3"); when(st.maxFive >= 3, "five3");
    when(st.maxPass >= 30, "pass30"); when(st.fasts >= 1, "fast"); when(st.cheers >= 1, "cheer"); when(st.boosts >= 1, "boost");
    when(st.maxHc >= 9, "master"); when(st.best >= L.TITLE_SCORE, "score"); when(st.plays >= 10, "plays10"); when(st.quizCorrect >= 5, "quiz5");
    when(members.length && members.every(met), "allmet"); when(crew.length && crew.every(met), "crewall");
    when(players.length && players.every(function (m) { return mvp[m.id] > 0; }), "mvpall");
    when(members.some(function (m) { return lv(m) >= 5; }), "gold");
    return got;
  };

  if (typeof module !== "undefined" && module.exports) module.exports = L;
  else root.Logic = L;
})(typeof window !== "undefined" ? window : this);
