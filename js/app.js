/* （パズル「つなげて！」の app.js の写しを、ピンボール用に直したもの）
 * 画面の切り替えと、試合の外の画面（ホーム・ティップオフ・ハーフタイム・結果・カード・記録・設定） */
(function () {
  "use strict";
  var L = window.Logic, G = window.Game, S = window.Store;
  // inGame が false の人（ヘッドコーチ以外のスタッフ）はどこにも出さない
  var MEMBERS = L.gameMembers(window.MEMBERS || []);
  var TRIVIA = window.TRIVIA || {};
  var TEAM = window.CREW_TEAM_NAME || "";
  var SCHEDULE = window.SCHEDULE || { games: [] };
  var COUPON_SCORE = 40000;
  var DEBUG = /[?&]debug=1/.test(location.search);
  var rng = L.rng();
  var current = null, match = null, afterHowto = null;
  var entered = false;   // 入口の画面（タップしてスタート）を通ったか。起動につき 1 回だけ
  var byId = {}; MEMBERS.forEach(function (m) { byId[m.id] = m; });
  var esc = G.esc;

  function $(id) { return document.getElementById(id); }

  /* ---------- 画面切り替え（ページ遷移せず 1 枚の中で） ---------- */
  function show(name) {
    var next = $("scr-" + name);
    if (!next || current === name) return;
    document.querySelectorAll(".screen.active").forEach(function (el) { el.classList.remove("active"); });
    next.classList.add("active");
    next.querySelectorAll(".scroll").forEach(function (s) { s.scrollTop = 0; });
    current = name;
    var scn = { game: "game", halftime: "half", result: "result", coupon: null }[name];
    if (scn !== null) Sound.scene(scn || "home");   // BGM の場面（小節の頭で切り替わる）
    if (name === "howto" && byId[L.HC_ID]) { var hf = $("howto-hc-face"); hf.innerHTML = ""; hf.appendChild(goldRing(Faces.avatar(byId[L.HC_ID], "62px"))); }
    if (name === "howto" && byId.p13) { var pf = $("howto-post-face"); pf.innerHTML = ""; pf.appendChild(Faces.avatar(byId.p13, "62px", "#ED6D00")); pf.insertAdjacentHTML("beforeend", "<b>#13</b>"); }
    if (name === "home") renderHome();
    if (name === "cards") renderCards();
    if (name === "records") renderRecords();
    if (name === "settings") renderSettings();
    if (name === "game") G.resize();
  }

  function goldRing(el) { el.classList.add("ring-gold"); return el; }
  function toast(text) {
    var t = $("toast"); t.textContent = text; t.classList.add("show");
    clearTimeout(toast.tm); toast.tm = setTimeout(function () { t.classList.remove("show"); }, 1800);
  }

  /* ---------- 設定 ---------- */
  /** 動きを減らす：設定か、端末の「視差効果を減らす」 */
  var mqReduce = window.matchMedia ? window.matchMedia("(prefers-reduced-motion: reduce)") : null;
  function reduceOn() { return !!(S.data.settings.reduceMotion || (mqReduce && mqReduce.matches)); }
  function vib(pattern) {
    var ua = navigator.userActivation;
    if (ua && !ua.hasBeenActive) return;
    if (S.data.settings.vibrate && navigator.vibrate) { try { navigator.vibrate(pattern); } catch (e) { /* */ } }
  }
  function soundLabels() {
    var on = !!S.data.settings.sound;
    document.querySelectorAll(".sound-toggle").forEach(function (b) { b.textContent = on ? "🔊 サウンド ON" : "🔇 サウンド OFF"; });
    document.querySelectorAll(".sound-toggle-icon").forEach(function (b) { b.textContent = on ? "🔊" : "🔇"; });
    $("splash-note").textContent = on ? "音が出ます" : "音は出ません";
  }
  /** BGM を鳴らす（入口の画面の間・画面を離れている間・一時停止中は鳴らさない） */
  function startBgm() {
    if (entered && S.data.settings.sound && !document.hidden && $("modal-pause").hidden) Sound.startBgm();
  }
  function applySettings() {
    var st = S.data.settings;
    document.body.classList.toggle("reduce", reduceOn());
    G.vibrate = !!st.vibrate;
    G.reduce = reduceOn();
    G.separate = !!st.separate;
    Sound.setEnabled(!!st.sound);
    if (st.sound) startBgm(); else Sound.stopBgm();
    soundLabels();
  }
  function renderSettings() {
    var st = S.data.settings;
    $("set-sound").checked = !!st.sound;
    $("set-vibrate").checked = !!st.vibrate;
    $("set-reduce").checked = !!st.reduceMotion;
    $("set-separate").checked = !!st.separate;
  }
  ["sound", "vibrate", "reduce", "separate"].forEach(function (k) {
    $("set-" + k).addEventListener("change", function (e) {
      var key = k === "reduce" ? "reduceMotion" : k;
      if (k === "sound") S.setSound(e.target.checked);
      else { S.data.settings[key] = e.target.checked; S.save(); }
      applySettings();
      if (k === "vibrate" && e.target.checked && navigator.vibrate) navigator.vibrate(20);
    });
  });

  /* ---------- 次のホームゲーム ---------- */
  var WD = ["日", "月", "火", "水", "木", "金", "土"];
  function nextGame() {
    var today = new Date(); today.setHours(0, 0, 0, 0);
    var games = (SCHEDULE.games || []).slice().sort(function (a, b) { return a.date < b.date ? -1 : 1; });
    for (var i = 0; i < games.length; i++) if (new Date(games[i].date + "T00:00:00") >= today) return games[i];
    return games[games.length - 1] || null;
  }
  function gameCard(title) {
    var g = nextGame();
    if (!g) return "";
    var d = new Date(g.date + "T00:00:00");
    return "<div class='next-game'>" +
      "<div class='ng-head'>" + (title || "次のホームゲーム") + "</div>" +
      "<div class='ng-date'>" + (d.getMonth() + 1) + "月" + d.getDate() + "日（" + WD[d.getDay()] + "）<span>" + esc(g.time || "") + "</span></div>" +
      "<div class='ng-vs'>愛媛オレンジバイキングス <small>vs</small> " + esc(g.opponent) + "</div>" +
      "<div class='ng-venue'>📍 " + esc(g.venue) + "</div>" +
      "<a class='btn btn-main btn-lg wide ng-ticket' href='" + esc(SCHEDULE.ticketUrl || "#") + "' target='_blank' rel='noopener'>チケット情報を見る</a>" +
      (SCHEDULE.sample !== false ? "<div class='sample-note'>※ 日程は見本です</div>" : "") +
      "</div>";
  }

  /* ---------- ホーム ---------- */
  function metCount() { return MEMBERS.filter(function (m) { return S.card(m.id).met; }).length; }
  function renderHome() {
    $("home-card-count").textContent = metCount() + " / " + MEMBERS.length;
    $("home-best").textContent = S.data.stats.best ? "ベスト " + S.data.stats.best.toLocaleString() : "";
    $("home-game").innerHTML = gameCard();
  }

  /* ---------- 試合の準備（ティップオフ） ---------- */
  function startMatch() {
    if (!S.data.seenHowto) { afterHowto = "play"; show("howto"); return; }
    var court = L.pickFive(MEMBERS, S.data.appear, rng), crew = L.pickCrew(MEMBERS, S.data.appear, rng);
    var forced = DEBUG && (location.search.match(/[?&]lineup=([^&]+)/) || [])[1];
    if (forced) {   // ?debug=1&lineup=p2,p1,p44,p3,p16（PG・SG・SF・PF・C の順。確かめ用）
      var picked = decodeURIComponent(forced).split(",").map(function (id) { return byId[id]; }).filter(function (m) { return m && m.type === "player"; });
      if (picked.length === 5) court = picked;
    }
    match = { court: court.slice(), crew: crew, played: court.slice(), newCards: [], quizExp: {}, quizCorrect: false };
    court.concat(crew).forEach(function (m) { S.data.appear[m.id] = (S.data.appear[m.id] || 0) + 1; meet(m); });
    meet(byId[L.HC_ID]); meet(byId[L.BALTO_ID]);          // ヘッドコーチとバルトは毎試合いる
    S.save();
    renderTipoff();
    show("tipoff");
  }
  /** はじめて出た人のカードを手に入れる。手に入れたら true */
  function meet(m) { var c = S.card(m.id); if (c.met) return false; c.met = true; match.newCards.push(m.id); return true; }
  function kanaOf(m) { return m.kana && m.kana !== m.name ? m.kana : ""; }
  function memberLine(m) { return G.nameHtml(m); }
  function memberSub(m) {
    if (m.type === "player") return esc(m.position || "");
    return esc(m.role || "");
  }
  /** プチ情報の枠。項目が無い人は空文字（枠を出さない）。which：番号 or "all" */
  function triviaHtml(m, which, extra) {
    var list = TRIVIA[m.id];
    if (!list || !list.length) return "";
    var items = which === "all" ? list : [list[which % list.length]];
    return "<div class='trivia" + (extra ? " " + extra : "") + "'><div class='trivia-head'>プチ情報<small>公式サイトより</small></div>" +
      items.map(function (it) {
        return "<div class='trivia-item'><div class='tq'>Q. " + esc(it.q) + "</div><div class='ta'>A. " + esc(it.a) + "</div></div>";
      }).join("") + "</div>";
  }
  /** 紹介カード（ハーフタイム・MVP のタップ）：写真・背番号・名前・ポジション（役職）＋プチ情報 */
  function introCard(m, triviaWhich) {
    var el = document.createElement("div");
    el.className = "intro-card";
    el.appendChild(Faces.photoBox(m));
    el.insertAdjacentHTML("beforeend", "<div class='ic-info'>" +
      (kanaOf(m) ? "<div class='kana'>" + esc(kanaOf(m)) + "</div>" : "") +
      "<div class='ic-name'>" + memberLine(m) + "</div><div class='sub'>" + memberSub(m) + "</div></div>" +
      triviaHtml(m, triviaWhich));
    return el;
  }
  function newBadge(m) { return match.newCards.indexOf(m.id) >= 0 ? "<div class='new-badge'>NEW<br><small>カード獲得</small></div>" : ""; }
  function renderTipoff() {
    var list = $("tipoff-list"), hc = byId[L.HC_ID];
    list.innerHTML = "<div class='tip-label'>スターティングファイブ</div>";
    match.court.forEach(function (m, i) {
      var pos = L.POSITIONS[i], row = document.createElement("div");
      row.className = "intro-row"; row.style.animationDelay = (i * 0.2) + "s";
      row.appendChild(Faces.avatar(m, "64px", "#ED6D00"));
      row.insertAdjacentHTML("beforeend", "<div class='intro-text'><div class='kana'>" + esc(kanaOf(m)) + "</div><div class='name'>" + memberLine(m) + "</div><div class='sub'><b class='pos'>" + pos + "</b>" + L.POS_NAMES[pos] + "</div></div>" + newBadge(m));
      list.appendChild(row);
    });
    var sp = document.createElement("div"); sp.className = "intro-row sp-row"; sp.style.animationDelay = "1s";
    sp.appendChild(goldRing(Faces.avatar(hc, "64px")));
    sp.insertAdjacentHTML("beforeend", "<div class='intro-text'><div class='sp-role'>ヘッドコーチ</div><div class='name'>" + memberLine(hc) + "</div></div>" + newBadge(hc) + "<div class='sp-desc'>金色の的。当てるほど、その後の得点アップ</div>");
    list.appendChild(sp);
    list.insertAdjacentHTML("beforeend", "<div class='tip-label'>応援レーン　" + esc(TEAM) + "</div>");
    var cr = document.createElement("div"); cr.className = "crew-row"; cr.style.animationDelay = "1.2s";
    match.crew.concat([byId[L.BALTO_ID]]).forEach(function (m) {
      var d = document.createElement("div"); d.className = "crew-one";
      d.appendChild(Faces.avatar(m, "56px", m.type === "mascot" ? "#ED6D00" : "#8E8E96"));
      d.insertAdjacentHTML("beforeend", "<b>" + esc(m.name) + "</b><small>" + (m.type === "mascot" ? "お助け役" : "応援") + "</small>" + (match.newCards.indexOf(m.id) >= 0 ? "<em>NEW</em>" : ""));
      cr.appendChild(d);
    });
    list.appendChild(cr);
    if (match.newCards.length) setTimeout(function () { Sound.play("card"); }, 600);
  }

  /* ---------- 自己ベストとの比較（ハーフタイム・結果・記録） ---------- */
  function num(n) { return Math.round(n).toLocaleString(); }
  function signed(n) { return (n > 0 ? "+" : n < 0 ? "−" : "±") + num(Math.abs(n)); }
  /** ハーフタイムの 1 行 */
  function halfVsHtml() {
    var best = G.best.score, tl = G.best.timeline, now = G.score();
    if (!best) return "<div class='half-vs'>最初の記録を作ろう</div>";
    if (L.validTimeline(tl, best)) {
      var ref = tl[L.TIMELINE_LEN / 2 - 1], d = now - ref;
      var word = now > best ? "もう自己ベストを更新中！" : d > 0 ? "このまま自己ベスト更新へ！" : d < 0 ? "後半で逆転しよう" : "まったくの互角！";
      return "<div class='half-vs " + (d > 0 ? "lead" : "") + "'><div class='hv-row'><span>前半 <b>" + num(now) + "</b>点</span><em>" + signed(d) + "</em></div>" +
        "<div class='hv-ref'>自己ベストのときの前半 " + num(ref) + "点</div><div class='hv-word'>" + word + "</div></div>";
    }
    return now > best ? "<div class='half-vs lead'>自己ベストを <b>+" + num(now - best) + "</b> 更新中！</div>"
      : "<div class='half-vs'>自己ベストまであと <b>" + num(best - now) + "</b>点</div>";
  }
  /** 得点の進み方の折れ線。lines：[{ tl, cls, label }]（後のものほど手前）。tl が無く best があれば、まっすぐな目安の線 */
  function timelineChart(lines) {
    var W = 320, H = 132, x0 = 8, x1 = 312, y0 = 108, y1 = 14, max = 1;
    lines.forEach(function (l) { max = Math.max(max, l.tl ? Math.max.apply(null, l.tl) : l.best); });
    var N = L.TIMELINE_LEN;
    function X(s) { return (x0 + (x1 - x0) * s / N).toFixed(1); }
    function Y(v) { return (y0 - (y0 - y1) * v / max).toFixed(1); }
    var h = "<div class='tl-chart'><div class='tl-legend'>" + lines.slice().reverse().map(function (l) { return "<span class='" + l.cls + "'>" + l.label + "</span>"; }).join("") + "</div>" +
      "<svg viewBox='0 0 " + W + " " + H + "' role='img' aria-label='得点の進み方'>" +
      "<line class='tl-axis' x1='" + x0 + "' y1='" + y0 + "' x2='" + x1 + "' y2='" + y0 + "'/>" +
      "<line class='tl-half' x1='" + X(N / 2) + "' y1='" + y1 + "' x2='" + X(N / 2) + "' y2='" + y0 + "'/>" +
      "<text x='" + X(N / 4) + "' y='125'>前半</text><text x='" + X(N / 2) + "' y='125' class='tl-ht'>ハーフタイム</text><text x='" + X(N * 3 / 4) + "' y='125'>後半</text>";
    lines.forEach(function (l) {
      var pts = [X(0) + "," + Y(0)], end = l.tl ? l.tl[N - 1] : l.best;
      if (l.tl) l.tl.forEach(function (v, i) { pts.push(X(i + 1) + "," + Y(v)); }); else pts.push(X(N) + "," + Y(end));
      h += "<polyline class='tl-line " + l.cls + (l.tl ? "" : " guess") + "' points='" + pts.join(" ") + "'/><circle class='tl-dot " + l.cls + "' cx='" + X(N) + "' cy='" + Y(end) + "' r='3.5'/>";
    });
    return h + "</svg></div>";
  }

  /* ---------- ハーフタイム ---------- */
  function startHalftime() {
    var body = $("half-body");
    var askable = rng() < 0.75 ? match.court : match.crew;                       // 選手を多めに。ヘッドコーチ・バルトは出題しない
    var m = askable[Math.floor(rng() * askable.length)];
    var fq = DEBUG && (location.search.match(/[?&]quiz=([^&]+)/) || [])[1];   // ?debug=1&quiz=c3（確かめ用）
    if (fq && byId[fq]) m = byId[fq];
    var q = L.makeQuiz(m, MEMBERS, rng);
    match.quiz = q;
    body.innerHTML = "<div class='half-score'><small>SCORE</small><b id='half-score-num'>" + G.score().toLocaleString() + "</b></div>" + halfVsHtml();
    var box = document.createElement("div"); box.className = "quiz";
    box.innerHTML = "<div class='quiz-label'>ハーフタイムクイズ</div><div class='quiz-q'>" + q.question + "</div>";
    var pic = document.createElement("div"); pic.className = "quiz-pic";
    pic.appendChild(Faces.avatar(m, "128px", "#ED6D00"));
    if (q.kind !== "face2name") {
      var nm = document.createElement("div"); nm.className = "quiz-name";
      nm.innerHTML = "<div class='kana'>" + esc(kanaOf(m)) + "</div><div class='name'>" + esc(m.name) + "</div>";
      pic.appendChild(nm);
    }
    box.appendChild(pic);
    var ch = document.createElement("div"); ch.className = "quiz-choices";
    q.choices.forEach(function (text, i) {
      var b = document.createElement("button");
      b.className = "btn btn-choice"; b.textContent = text;
      b.addEventListener("click", function () { answerQuiz(i, ch, box); });
      ch.appendChild(b);
    });
    box.appendChild(ch);
    body.appendChild(box);
    show("halftime");
  }
  /** ハーフタイムクイズの答え合わせ（正解も不正解も派手に。点滅はしない） */
  function answerQuiz(i, ch, box) {
    var q = match.quiz;
    if (q.done) return;
    q.done = true;
    var ok = i === q.answer, red = reduceOn();
    var btns = ch.querySelectorAll("button"), chosen = btns[i], right = btns[q.answer];
    btns.forEach(function (b) { b.disabled = true; });
    chosen.classList.add("chosen");
    var m = q.member;
    // 大きな「正解！」「おしい！」
    var burst = document.createElement("div");
    burst.className = "quiz-burst " + (ok ? "ok" : "ng");
    burst.textContent = ok ? "正解！" : "おしい！";
    $("app").appendChild(burst);
    setTimeout(function () { burst.remove(); }, 1700);

    var fb = document.createElement("div"); fb.className = "quiz-feedback " + (ok ? "ok" : "ng");
    fb.appendChild(hoopAnim(ok));
    if (ok) {
      chosen.classList.add("right", "glow");
      match.quizCorrect = true;
      match.quizExp[m.id] = (match.quizExp[m.id] || 0) + 10;
      var before = G.score();
      G.addScore(L.QUIZ_BONUS);   // HC の倍率は掛けない
      fb.insertAdjacentHTML("beforeend", "<div class='fb-line'>ボーナス <span class='bonus'>+<span id='bonus-num'>0</span></span></div>" +
        "<small>" + esc(m.name) + " のカードに経験値 +10</small>");
      Sound.play("correct"); vib([40, 60, 40, 60, 80]);
      if (window.FX && !red) FX.rain(170, { spread: 1500, life: 3600, fill: 0.35 });
      else domConfetti(30);
      setTimeout(function () { bonusFly(before, G.score()); }, red ? 50 : 350);
    } else {
      chosen.classList.add("wrong", "shake");
      setTimeout(function () { right.classList.add("right", "reveal"); }, red ? 0 : 450);
      fb.insertAdjacentHTML("beforeend", "<div class='fb-line'>正解は「" + esc(q.choices[q.answer]) + "」</div>" +
        "<small>顔と名前を覚えて、次は正解を！</small>");
      Sound.play("wrong"); vib([60, 40, 60]);
      setTimeout(function () { Sound.play("rim"); }, red ? 0 : 520);
    }
    box.appendChild(fb);
    setTimeout(function () { fb.scrollIntoView({ behavior: red ? "auto" : "smooth", block: "nearest" }); }, 60);
    // 選手紹介カード（めくれるように出る。プチ情報は毎回ちがう項目を順番に）
    setTimeout(function () {
      var seenT = S.data.triviaSeen || (S.data.triviaSeen = {});
      var idx = seenT[m.id] || 0;
      if (TRIVIA[m.id]) { seenT[m.id] = idx + 1; S.save(); }
      if (!ok) fb.insertAdjacentHTML("beforeend", "<div class='fb-head'>正解はこの人</div>");
      var card = introCard(m, idx);
      card.classList.add("flip-in");
      fb.appendChild(card);
      Sound.play("flip");
      var next = document.createElement("button");
      next.className = "btn btn-main btn-lg wide"; next.textContent = "次へ（メンバーチェンジ）";
      next.addEventListener("click", showSubs);
      fb.appendChild(next);
      setTimeout(function () { card.scrollIntoView({ behavior: red ? "auto" : "smooth", block: "start" }); }, 80);
    }, red ? 200 : ok ? 1500 : 1300);
  }
  /** ゴールの絵：正解はスウィッシュ、不正解はリングにはじかれる（SVG・CSS の動き） */
  function hoopAnim(ok) {
    var el = document.createElement("div");
    el.className = "hoop-anim " + (ok ? "swish" : "miss");
    var net = "";
    for (var k = 0; k <= 6; k++) net += "<line x1='" + (60 + k * 13.3) + "' y1='62' x2='" + (72 + k * 9.3) + "' y2='100'/>";
    el.innerHTML = "<svg viewBox='0 0 220 120' aria-hidden='true'>" +
      "<rect class='hb' x='55' y='4' width='110' height='56' rx='5'/><rect class='hb-in' x='88' y='24' width='44' height='26'/>" +
      "<g class='net'>" + net + "<line x1='64' y1='76' x2='156' y2='76'/><line x1='70' y1='90' x2='150' y2='90'/></g>" +
      "<g class='ball-g'><circle class='hball' cx='110' cy='-26' r='15'/><path class='hball-l' d='M95 -26 H125 M110 -41 V-11'/></g>" +
      "<ellipse class='rim' cx='110' cy='62' rx='52' ry='7'/></svg>";
    return el;
  }
  /** 「+1,000」がカウントアップして、上のスコアへ飛んでいく */
  function bonusFly(from, to) {
    var num = $("bonus-num"), pill = $("half-score-num");
    if (!num || !pill) return;
    var red = reduceOn();
    if (red) { num.textContent = "1,000"; pill.textContent = to.toLocaleString(); return; }
    var t0 = performance.now(), k0 = -1;
    (function step(now) {
      var k = Math.min(1, (now - t0) / 600), v = Math.round(1000 * k / 10) * 10;
      num.textContent = v.toLocaleString();
      var tick = Math.floor(k * 10);
      if (tick !== k0) { k0 = tick; Sound.play("count", tick); }
      if (k < 1) return requestAnimationFrame(step);
      // 飛ばす：数字の写しを上のスコアへ
      var src = num.parentNode.getBoundingClientRect(), dst = pill.getBoundingClientRect(), app = $("app").getBoundingClientRect();
      var fly = document.createElement("div");
      fly.className = "bonus-fly"; fly.textContent = "+1,000";
      fly.style.left = (src.left - app.left) + "px"; fly.style.top = (src.top - app.top) + "px";
      $("app").appendChild(fly);
      requestAnimationFrame(function () {
        fly.style.transform = "translate(" + (dst.left - src.left) + "px," + (dst.top - src.top) + "px) scale(.6)";
        fly.style.opacity = "0.2";
      });
      setTimeout(function () {
        fly.remove(); Sound.play("coin");
        pill.parentNode.classList.add("hit");
        var s0 = performance.now();
        (function up(n2) {
          var kk = Math.min(1, (n2 - s0) / 450);
          pill.textContent = Math.round(from + (to - from) * kk).toLocaleString();
          if (kk < 1) requestAnimationFrame(up);
        })(s0);
      }, 520);
    })(t0);
  }
  function showSubs() {
    var subs = L.pickSubs(match.court, MEMBERS, S.data.appear, rng);
    match.subs = subs;
    var body = $("half-body");
    body.innerHTML = "<div class='subs-title'>メンバーチェンジ</div>";
    subs.forEach(function (s, i) {
      S.data.appear[s.in.id] = (S.data.appear[s.in.id] || 0) + 1;
      var isNew = meet(s.in), pos = L.POSITIONS[s.slot];
      match.played.push(s.in);
      var row = document.createElement("div");
      row.className = "sub-row"; row.style.animationDelay = (i * 0.3) + "s";
      var out = document.createElement("div"); out.className = "sub-side out";
      out.appendChild(Faces.avatar(s.out, "64px", "#6E6E76"));
      out.insertAdjacentHTML("beforeend", "<div class='sub-tag'>OUT</div><div class='sub-name'>" + memberLine(s.out) + "</div>");
      var arrow = document.createElement("div"); arrow.className = "sub-arrow"; arrow.textContent = "→";
      var inn = document.createElement("div"); inn.className = "sub-side in";
      inn.appendChild(Faces.avatar(s.in, "64px", "#ED6D00"));
      inn.insertAdjacentHTML("beforeend", "<div class='sub-tag'>IN　" + pos + (isNew ? "・NEW" : "") + "</div><div class='kana'>" + esc(kanaOf(s.in)) + "</div><div class='sub-name'>" + memberLine(s.in) + "</div>");
      row.appendChild(out); row.appendChild(arrow); row.appendChild(inn);
      body.appendChild(row);
    });
    S.save();
    var btn = document.createElement("button");
    btn.className = "btn btn-main btn-xl wide"; btn.textContent = "後半スタート";
    btn.addEventListener("click", function () {
      G.applySubs(match.subs);
      match.court = G.court.slice();
      Sound.newHalf();   // 後半も試合中の曲を頭から
      show("game");
      requestAnimationFrame(function () { G.startHalf(2); });
    });
    body.appendChild(btn);
    Sound.play("whistle");
  }

  /* ---------- 結果 ---------- */
  function finishMatch() {
    var res = G.result();
    G.stop();
    var d = S.data, st = d.stats;
    var prevBest = st.best || 0, isRecord = res.score > prevBest;
    if (isRecord) d.bestTimeline = res.timeline;
    st.plays++; st.best = Math.max(prevBest, res.score);
    var c = res.counts;
    st.maxHits = Math.max(st.maxHits, res.hits); st.maxShots = Math.max(st.maxShots, res.shots); st.maxPass = Math.max(st.maxPass, c.maxPass);
    st.maxFive = Math.max(st.maxFive, c.allfive); st.maxThree = Math.max(st.maxThree, c.three); st.maxHc = Math.max(st.maxHc, res.hc);
    st.dunks += c.dunk; st.fasts += c.fast; st.cheers += c.cheer; st.boosts += c.boost;
    if (res.mvp) d.mvp[res.mvp.id] = (d.mvp[res.mvp.id] || 0) + 1;
    if (match.quizCorrect) st.quizCorrect++;
    var now = new Date();
    d.top.push({ score: res.score, date: now.getFullYear() + "/" + (now.getMonth() + 1) + "/" + now.getDate() });
    d.top.sort(function (a, b) { return b.score - a.score; });
    // 今回の順位：自分より高い記録の数＋1（同点は同じ順位）。10 位より下は「ランク外」
    var rank = d.top.filter(function (t) { return t.score > res.score; }).length + 1;
    d.top = d.top.slice(0, 10);
    // 経験値
    var gains = [], seen = {};
    match.played.concat([byId[L.HC_ID]], match.crew, [byId[L.BALTO_ID]]).forEach(function (m) {
      if (seen[m.id]) return; seen[m.id] = true;
      var c = S.card(m.id);
      var before = L.levelFromExp(c.exp);
      var add = (res.expGain[m.id] || 0) + (match.quizExp[m.id] || 0);
      c.exp += add;
      var after = L.levelFromExp(c.exp);
      gains.push({ m: m, add: add, lv: after, up: after > before, isNew: match.newCards.indexOf(m.id) >= 0 });
    });
    // 称号
    var titles = L.evalTitles(d, MEMBERS);
    var newTitles = titles.filter(function (t) { return d.titles.indexOf(t) < 0; });
    d.titles = titles;
    S.save();
    // MVP＝いちばん多く当たった選手（1 回も当たっていないときは出さない）
    var mvp = res.mvp && byId[res.mvp.id], mvpN = res.mvp ? res.mvp.n : 0;
    renderResult(res, { isRecord: isRecord, prevBest: prevBest, rank: rank, plays: st.plays, top: d.top, gains: gains, newTitles: newTitles, mvp: mvp, mvpN: mvpN });
    show("result");
    if (!isRecord) domConfetti(30);   // 更新したときは、得点が自己ベストの線を越えた瞬間に（revealScore）
  }

  /** 今回の順位の 1 行（ファーストビュー用）。上位 10 件の中の順位。10 位より下は「ランク外」 */
  function rankHeadHtml(score, info) {
    var top = info.top, rank = info.rank, inTop = rank <= top.length && rank <= 10;
    if (inTop) return "<div class='rank-head" + (rank === 1 ? " first" : "") + "'><small>今回の順位</small><span><b>" + rank + "</b>位</span><small>これまでの " + info.plays + " 回の中で</small></div>";
    var last = top[top.length - 1];
    return "<div class='rank-head out'><small>今回の順位</small><span>ランク外</span><small>10位まであと <b>" + num(last.score - score + 1) + "</b>点</small></div>";
  }
  /** これまでの記録の表（下のほう）。上位 5 件と、今回の行を並べる */
  function rankListHtml(info) {
    var top = info.top, rank = info.rank, inTop = rank <= top.length && rank <= 10, h = "<div class='rank-box'><ol class='top-list rank-list'>";
    function row(i, me) { return "<li" + (me ? " class='me'" : "") + "><span class='rk'>" + (i + 1) + "</span><b>" + num(top[i].score) + "</b><small>" + (me ? "今回" : esc(top[i].date)) + "</small></li>"; }
    for (var i = 0; i < Math.min(5, top.length); i++) h += row(i, inTop && i === rank - 1);
    if (inTop && rank > 5) h += (rank > 6 ? "<li class='gap'>…</li>" : "") + row(rank - 1, true);
    return h + "</ol></div>";
  }

  function renderResult(res, info) {
    var body = $("result-body"), m = info.mvp;
    var h = "<div class='res-head'>試合終了</div>";
    h += "<div class='res-score' id='res-score'><small>スコア</small><b id='res-score-num'>0</b></div>";
    var pb = info.prevBest, top = Math.max(res.score, pb, 1), first = info.isRecord && !pb;
    if (pb) {   // どこまで届いたかのバー。縦線＝自己ベスト
      var mark = pb / top * 100;
      h += "<div class='res-race'><div class='rr-bar'><i id='rr-fill'></i><i id='rr-over' style='left:" + mark + "%'></i></div>" +
        "<div class='rr-best' style='left:" + mark + "%'></div><div class='rr-label" + (mark < 25 ? " l" : mark > 75 ? " r" : "") + "' style='left:" + mark + "%'>自己ベスト " + num(pb) + "</div></div>";
    }
    if (info.isRecord) {
      h += "<div class='new-record wait' id='new-record'><div class='nr-balto' id='nr-balto'></div><div class='nr-text'>" + (first ? "初記録！<small>この記録が、次の目標になります</small>" : "NEW RECORD!<small>自己ベスト更新</small>") + "</div></div>";
      if (pb) h += "<div class='res-best up wait' id='res-verdict'>自己ベスト " + num(pb) + " → <b>" + num(res.score) + "</b>（+" + num(res.score - pb) + "）</div>";
    } else if (pb) {
      h += "<div class='res-best wait' id='res-verdict'>" + (res.score === pb ? "自己ベストに並びました！" : "自己ベストまであと <b>" + num(pb - res.score) + "</b>") + "</div>";
    }
    // 1 画面目：スコア → 自己ベストまで → 今回の順位 → 来場クーポン → 本日の MVP
    h += rankHeadHtml(res.score, info);
    if (res.score >= COUPON_SCORE) {
      h += "<button class='btn btn-gold btn-lg wide' data-act='coupon'>🎟 来場クーポンを受け取る</button>";
    } else {
      h += "<div class='coupon-hint'>" + COUPON_SCORE.toLocaleString() + "点以上で来場クーポン（あと <b>" + (COUPON_SCORE - res.score).toLocaleString() + "</b> 点）</div>";
    }
    if (m) {
      var hasT = !!(TRIVIA[m.id] && TRIVIA[m.id].length);
      h += "<div class='mvp" + (hasT ? " tappable" : "") + "'" + (hasT ? " data-act='mvp-more' role='button'" : "") + "><div class='mvp-label'>本日の MVP</div><div class='mvp-av' id='mvp-av'></div>" +
        "<div class='kana'>" + esc(kanaOf(m)) + "</div><div class='mvp-name'>" + memberLine(m) + "</div>" +
        "<div class='sub'>" + memberSub(m) + "</div>" +
        "<div class='mvp-n'>" + info.mvpN + " ヒット</div>" +
        triviaHtml(m, 0) +
        (hasT && TRIVIA[m.id].length > 1 ? "<div class='mvp-more'>タップでほかのプチ情報 ›</div>" : "") + "</div>";
      match.mvp = m;
    }
    h += "<div class='res-sec'>これまでの記録</div>" + rankListHtml(info);
    var c = res.counts;
    h += "<div class='res-stats'><div><small>ヒット</small><b>" + res.hits + "</b></div><div><small>シュート</small><b>" + res.shots + "</b></div><div><small>最長パス</small><b>" + c.maxPass + "</b></div></div>" +
      "<div class='shot-line'><span>2P <b>" + c.two + "</b></span><span>3P <b>" + c.three + "</b></span><span>DUNK <b>" + c.dunk + "</b></span><span>クイズ <b>" + (match.quizCorrect ? "正解" : "−") + "</b></span></div>";
    if (byId[L.HC_ID]) h += "<div class='res-hc'><span id='res-hc-face'></span>HC の作戦　<b>×" + L.hcStep(res.hc).mult.toFixed(1) + "</b>（" + res.hc + " 回ヒット）</div>";
    h += "<div class='res-sec'>獲得した経験値</div><div class='gain-list' id='gain-list'></div>";
    if (info.newTitles.length) {
      h += "<div class='res-sec'>称号を獲得</div><div class='title-badges'>" + info.newTitles.map(function (id) {
        var t = L.TITLES.filter(function (x) { return x.id === id; })[0];
        return "<div class='badge got'><b>🏅 " + esc(t.name) + "</b><small>" + esc(t.desc) + "</small></div>";
      }).join("") + "</div>";
    }
    if (m) {
      var who = m.type === "player" ? esc(m.name) + " 選手" : m.type === "mascot" ? esc(m.name) :
        m.type === "crew" ? esc(TEAM) + " の " + esc(m.name) + " さん" : esc(m.name) + " さん";
      h += "<div class='go-stadium'>本日の MVP<br><b>" + who + "</b> に<br>会場で会いに行こう！</div>";
    }
    h += gameCard("次のホームゲーム");
    body.innerHTML = h;
    if ($("res-hc-face")) $("res-hc-face").appendChild(Faces.avatar(byId[L.HC_ID], "28px"));
    if (m) $("mvp-av").appendChild(Faces.avatar(m, "120px", "#ED6D00"));
    var balto = byId.m1;
    if (info.isRecord && balto) $("nr-balto").appendChild(Faces.avatar(balto, "76px", "#ED6D00"));
    var gl = $("gain-list");
    info.gains.forEach(function (gn) {
      var row = document.createElement("div"); row.className = "gain";
      row.appendChild(Faces.avatar(gn.m, "44px"));
      row.insertAdjacentHTML("beforeend", "<div class='gain-name'>" + memberLine(gn.m) + "</div>" +
        "<div class='gain-exp'>+" + gn.add + "<small>EXP</small></div>" +
        "<div class='gain-lv'>Lv" + gn.lv + (gn.up ? " <em>UP!</em>" : "") + (gn.isNew ? " <em class='nw'>NEW</em>" : "") + "</div>");
      gl.appendChild(row);
    });
    revealScore(res.score, info);
    match.lastScore = res.score;
  }
  /** 得点のカウントアップ。バーが自己ベストの線を越えた瞬間に「NEW RECORD!」、届かなければ最後に「あと ○○○」 */
  function revealScore(to, info) {
    var el = $("res-score-num"), fill = $("rr-fill"), over = $("rr-over"), rec = $("new-record"), verdict = $("res-verdict");
    var pb = info.prevBest, top = Math.max(to, pb, 1), crossed = false;
    function set(v) {
      el.textContent = num(v);
      if (fill) { fill.style.transform = "scaleX(" + Math.min(v, pb) / top + ")"; over.style.transform = "scaleX(" + Math.max(0, v - pb) / top + ")"; }
    }
    function cross() {
      crossed = true;
      rec.classList.remove("wait"); $("res-score").classList.add("over");
      if (current !== "result") return;
      Sound.play("record"); vib([40, 40, 80]); domConfetti(80);
    }
    function done() { if (rec && !crossed) cross(); if (verdict) verdict.classList.remove("wait"); }
    if (reduceOn()) { set(to); requestAnimationFrame(done); return; }
    var t0 = null, dur = 1700;
    requestAnimationFrame(function step(now) {
      if (!el.isConnected) return;
      if (t0 === null) t0 = now + 250;
      var k = Math.max(0, Math.min(1, (now - t0) / dur)), v = to * (1 - Math.pow(1 - k, 2.4));
      set(k === 1 ? to : Math.floor(v / 10) * 10);
      if (rec && pb && !crossed && v > pb) cross();
      if (k < 1) requestAnimationFrame(step); else done();
    });
  }

  /** 画面全体にふる紙ふぶき（DOM・点滅なし） */
  function domConfetti(n) {
    if (S.data.settings.reduceMotion) n = Math.ceil(n / 5);
    var app = $("app"), colors = ["#ED6D00", "#FF9A3C", "#8E8E96", "#fff", "#ED6D00"];
    for (var i = 0; i < n; i++) {
      var p = document.createElement("i");
      p.className = "confetti";
      p.style.left = (Math.random() * 100) + "%";
      p.style.background = colors[i % colors.length];
      p.style.animationDuration = (1.6 + Math.random() * 1.4) + "s";
      p.style.animationDelay = (Math.random() * 0.4) + "s";
      p.style.setProperty("--dx", ((Math.random() - 0.5) * 120) + "px");
      app.appendChild(p);
      setTimeout(function (el) { el.remove(); }.bind(null, p), 3600);
    }
  }

  /* ---------- クーポン（見本） ---------- */
  function renderCoupon() {
    var now = new Date();
    $("coupon-body").innerHTML =
      "<div class='coupon'><div class='coupon-stamp'>見本</div>" +
      "<img src='assets/logo.png' alt='' draggable='false'>" +
      "<div class='coupon-title'>来場クーポン</div>" +
      "<div class='coupon-gift'>会場でこの画面をご提示ください<br><b>オリジナルステッカー プレゼント</b></div>" +
      "<div class='coupon-meta'>" + now.getFullYear() + "/" + (now.getMonth() + 1) + "/" + now.getDate() + (match && match.lastScore ? "・" + match.lastScore.toLocaleString() + " 点" : "") + "</div>" +
      "<div class='sample-note'>※ これは見本です。実際にはご利用いただけません。</div></div>" + gameCard();
  }

  /* ---------- カード ---------- */
  function stars(lv) { var s = ""; for (var i = 1; i <= 5; i++) s += i <= lv ? "★" : "☆"; return s; }
  function renderCards() {
    var grid = $("card-grid");
    grid.innerHTML = "";
    var n = metCount();
    $("cards-count").textContent = n + " / " + MEMBERS.length + (n === MEMBERS.length ? " コンプリート！" : "");
    MEMBERS.forEach(function (m) {
      var c = S.card(m.id), lv = c.met ? L.levelFromExp(c.exp) : 0;
      var el = document.createElement("button");
      el.className = "card-mini lv" + lv + (c.met ? "" : " locked");
      if (c.met) {
        el.appendChild(Faces.avatar(m, "100%"));
        el.insertAdjacentHTML("beforeend", "<div class='cm-name'>" + (m.type === "player" ? "<span class='num'>#" + m.number + "</span><br>" : "<span class='role'>" + esc(L.shortRole(m)) + "</span><br>") + esc(m.name) + "</div><div class='cm-stars'>" + stars(lv) + "</div>");
        el.addEventListener("click", function () { openCard(m); });
      } else {
        el.innerHTML = "<div class='avatar avatar-q'>？</div><div class='cm-name'>未獲得</div>";
        el.disabled = true;
      }
      grid.appendChild(el);
    });
  }
  function openCard(m) {
    var c = S.card(m.id), lv = L.levelFromExp(c.exp), nx = L.nextLevelExp(c.exp);
    var wrap = $("card-big");
    wrap.innerHTML = "";
    var card = document.createElement("div");
    card.className = "card-big lv" + lv;
    var front = document.createElement("div"); front.className = "cb-face cb-front";
    front.appendChild(Faces.photoBox(m));
    var prevExp = L.LEVEL_EXP[lv - 1] || 0;
    var ratio = nx ? (c.exp - prevExp) / (nx - prevExp) : 1;
    front.insertAdjacentHTML("beforeend",
      "<div class='cb-info'><div class='kana'>" + esc(kanaOf(m)) + "</div><div class='cb-name'>" + memberLine(m) + "</div>" +
      "<div class='sub'>" + (m.type === "player" ? "" : esc(m.role || "")) + "</div>" +
      "<div class='cb-lv'>Lv" + lv + " <span>" + stars(lv) + "</span></div>" +
      "<div class='cb-exp'><i style='transform:scaleX(" + Math.min(1, ratio) + ")'></i></div>" +
      "<div class='cb-next'>" + (nx ? "次のレベルまで あと " + (nx - c.exp) + " EXP" : "レベル MAX") + "</div></div>");
    var back = document.createElement("div"); back.className = "cb-face cb-back";
    var p = m.profile || {};
    function item(label, val, need) {
      if (val == null || val === "") return "";   // 情報の無い項目は出さない
      if (lv < need) return "<div class='pf locked'><span>" + label + "</span><b>Lv" + need + " で公開</b></div>";
      return "<div class='pf'><span>" + label + "</span><b>" + esc(val == null || val === "" ? "−" : val) + "</b></div>";
    }
    var bh = "<div class='cb-back-title'>" + esc(m.name) + "</div>";
    if (m.type === "player") {
      bh += item("ポジション", m.position, 2) + item("英字名", m.en, 2) +
        item("身長", p.height, 3) + item("体重", p.weight, 3) + item("生年月日", p.birthday, 3) +
        item("出身地", p.birthplace, 3) + item("出身校", p.school, 3);
    } else {
      bh += item("役職", m.role, 1);
      if (m.type === "crew") bh += item("チーム", TEAM, 1);
      else bh += item("英字名", m.en, 2);
      bh += item(m.type === "mascot" ? "誕生日" : "生年月日", p.birthday, 3) + item("出身地", p.birthplace, 3) + item("出身校", p.school, 3);
    }
    bh += triviaHtml(m, "all", "in-card");
    if (m.photoMissing) bh += "<div class='small-note'>写真準備中</div>";
    back.innerHTML = bh;
    card.appendChild(front); card.appendChild(back);
    wrap.appendChild(card);
    var row = document.createElement("div"); row.className = "cb-buttons";
    row.innerHTML = "<button class='btn btn-sub btn-lg' data-act='card-flip'>裏面を見る</button><button class='btn btn-main btn-lg' data-act='modal-close'>閉じる</button>";
    wrap.appendChild(row);
    $("modal-card").hidden = false;
  }

  /* ---------- 記録 ---------- */
  function renderRecords() {
    var d = S.data, st = d.stats;
    var h = "<div class='rec-best'><small>自己ベスト</small><b>" + (st.best || 0).toLocaleString() + "</b><small>点</small></div>";
    if (st.best && L.validTimeline(d.bestTimeline, st.best)) h += timelineChart([{ tl: d.bestTimeline, cls: "cur", label: "自己ベストの進み方" }]);
    h += "<div class='res-stats'><div><small>最多ヒット</small><b>" + st.maxHits + "</b></div><div><small>最多シュート</small><b>" + st.maxShots + "</b></div><div><small>最長パス</small><b>" + st.maxPass + "</b></div></div><div class='rec-plays'>プレイ回数 <b>" + st.plays + "</b> 回</div>";
    h += "<div class='res-sec'>ハイスコア TOP10</div><ol class='top-list'>";
    if (!d.top.length) h += "<li class='empty'>まだ記録がありません</li>";
    d.top.forEach(function (t, i) { h += "<li><span class='rk'>" + (i + 1) + "</span><b>" + t.score.toLocaleString() + "</b><small>" + esc(t.date) + "</small></li>"; });
    h += "</ol><div class='res-sec'>称号（" + L.TITLES.filter(function (t) { return d.titles.indexOf(t.id) >= 0; }).length + " / " + L.TITLES.length + "）</div><div class='title-badges'>";
    L.TITLES.forEach(function (t) {
      var got = d.titles.indexOf(t.id) >= 0;
      h += "<div class='badge " + (got ? "got" : "") + "'><b>" + (got ? "🏅 " : "🔒 ") + esc(t.name) + "</b><small>" + esc(t.desc) + "</small></div>";
    });
    h += "</div>";
    $("records-body").innerHTML = h;
  }

  function seedOf() { var q = DEBUG && (location.search.match(/[?&]seed=(\d+)/) || [])[1]; return q ? +q : undefined; }   // ?debug=1&seed=5（確かめ用）

  /* ---------- 一時停止 ---------- */
  function pauseGame() {
    if (current !== "game") return;
    if (G.pause()) { $("modal-pause").hidden = false; Sound.stopBgm(); }
  }
  function resumeGame() {
    $("modal-pause").hidden = true; G.resume();
    startBgm();
  }

  /* ---------- ボタン ---------- */
  var actions = {
    "title-play": function () { startMatch(); },
    "play": function () { startMatch(); },
    "go-home": function () { show("home"); },
    "go-cards": function () { show("cards"); },
    "go-records": function () { show("records"); },
    "go-settings": function () { show("settings"); },
    "go-howto": function () { afterHowto = current === "settings" ? "settings" : "home"; show("howto"); },
    "howto-next": function () {
      S.data.seenHowto = true; S.save();
      var to = afterHowto; afterHowto = null;
      if (to === "play") startMatch(); else show(to || "home");
    },
    "tipoff-start": function () {
      Sound.newHalf();   // 試合中の曲を頭から
      show("game");
      requestAnimationFrame(function () {
        G.start({ court: match.court, crew: match.crew, hc: byId[L.HC_ID], balto: byId[L.BALTO_ID], reduce: reduceOn(), separate: !!S.data.settings.separate, best: S.data.stats.best || 0, bestTimeline: S.data.bestTimeline, seed: seedOf() });
        G.startHalf(1);
      });
    },
    "sound-toggle": function () {
      S.setSound(!S.data.settings.sound); applySettings();
      if (S.data.settings.sound) Sound.play("tap");
    },
    "pause": function () { pauseGame(); },
    "resume": function () { resumeGame(); },
    "restart": function () { $("modal-pause").hidden = true; G.stop(); startMatch(); startBgm(); },
    "quit": function () { $("modal-pause").hidden = true; G.stop(); show("home"); startBgm(); },
    "reset-ask": function () { $("modal-confirm").hidden = false; },
    "reset-do": function () { S.reset(); applySettings(); $("modal-confirm").hidden = true; toast("データを消去しました"); renderSettings(); },
    "modal-close": function () { $("modal-confirm").hidden = true; $("modal-card").hidden = true; },
    "mvp-more": function () {
      var m = match && match.mvp; if (!m) return;
      var wrap = $("card-big"); wrap.innerHTML = "";
      var card = introCard(m, "all"); card.classList.add("in-modal");
      wrap.appendChild(card);
      wrap.insertAdjacentHTML("beforeend", "<div class='cb-buttons'><button class='btn btn-main btn-lg' data-act='modal-close'>閉じる</button></div>");
      $("modal-card").hidden = false;
    },
    "card-flip": function (el) {
      var c = document.querySelector(".card-big"); if (!c) return;
      c.classList.toggle("flipped");
      if (el) el.textContent = c.classList.contains("flipped") ? "表面を見る" : "裏面を見る";
    },
    "coupon": function () { renderCoupon(); show("coupon"); },
    "back-result": function () { show("result"); }
  };
  document.addEventListener("click", function (e) {
    var el = e.target.closest("[data-act]");
    if (!el) return;
    var fn = actions[el.getAttribute("data-act")];
    if (fn) { e.preventDefault(); Sound.unlock(); fn(el); }
  });
  $("modal-card").addEventListener("click", function (e) { if (e.target.id === "modal-card") $("modal-card").hidden = true; });

  /* ---------- ブラウザらしい動きを止める ---------- */
  document.addEventListener("touchmove", function (e) {
    if (!e.target.closest(".scroll, .in-modal, .cb-back")) e.preventDefault();
  }, { passive: false });
  ["gesturestart", "gesturechange", "gestureend"].forEach(function (t) {
    document.addEventListener(t, function (e) { e.preventDefault(); }, { passive: false });
  });
  var lastTouchEnd = 0;
  document.addEventListener("touchend", function (e) {
    var now = Date.now();
    if (now - lastTouchEnd < 320 && !e.target.closest("input,label,a")) e.preventDefault(); // ダブルタップ拡大を止める
    lastTouchEnd = now;
  }, { passive: false });
  document.addEventListener("dragstart", function (e) { e.preventDefault(); });
  document.addEventListener("contextmenu", function (e) { if (!e.target.closest("a")) e.preventDefault(); });

  /* 画面を離れたら自動で一時停止 */
  document.addEventListener("visibilitychange", function () {
    if (document.hidden) {
      if (!(DEBUG && /[?&]noautopause=1/.test(location.search))) pauseGame();
      Sound.stopBgm();
    } else startBgm();
  });

  /* ---------- 起動 ---------- */
  S.load();
  G.init();
  G.onHalfEnd = function (half) {
    if (half === 1) startHalftime(); else finishMatch();
  };
  document.querySelectorAll("img").forEach(function (im) {
    im.draggable = false;
    im.addEventListener("error", function () { im.style.visibility = "hidden"; });
  });
  document.body.classList.toggle("reduce", reduceOn());
  G.vibrate = !!S.data.settings.vibrate;
  G.reduce = reduceOn();
  G.separate = !!S.data.settings.separate;
  soundLabels();

  /* ---------- 音を鳴らし始める ----------
   * 設定が ON でも、ブラウザの制限で最初の操作までは鳴らせない。画面のどこかにふれたら AudioContext を作って鳴らす。
   * タッチでは「指をふれた瞬間」はまだ操作と認められず、指を離したとき（touchend・click）に認められるので両方で試す。
   * 画面に戻ったあとなどに止まっていれば、次の操作でもう一度動かす（そのため外さずに残す）。
   */
  function wakeAudio(e) {
    if (!entered || !S.data.settings.sound) return;
    var ua = navigator.userActivation;
    if (ua && !ua.isActive) return;                                     // まだ鳴らせない（呼ぶと警告が出る）
    if (e.target.closest && e.target.closest("[data-act='sound-toggle']")) return;   // OFF にする操作で一瞬鳴らさない
    if (!Sound.enabled) Sound.setEnabled(true); else Sound.unlock();
    startBgm();
  }
  ["pointerdown", "mousedown", "touchstart", "touchend", "pointerup", "click", "keydown"].forEach(function (t) {
    document.addEventListener(t, wakeAudio, { capture: true, passive: true });
  });

  Faces.init(MEMBERS, function () { document.body.classList.add("ready"); });

  /* ---------- 入口の画面（タップしてスタート） ----------
   * 最初の操作の前は音を出せないので、タイトルの前に 1 枚はさむ。その間に曲を読んでおき、タップで頭から鳴らす。
   * はじめから音を出せるブラウザ（ホーム画面のアプリ・再生を許可済みなど）では、見せずにタイトルへ進む。
   */
  var splash = $("splash");
  function enter(skip) {
    if (entered) return;
    entered = true;
    if (S.data.settings.sound && skip !== "silent") { Sound.setEnabled(true); startBgm(); }
    show("title");
    splash.classList.add("leave");
    setTimeout(function () { splash.hidden = true; }, reduceOn() ? 0 : 400);
  }
  splash.addEventListener("click", function (e) { if (!e.target.closest("[data-act]")) enter(); });
  function openSplash() { if (!entered) splash.classList.add("ready"); }
  if (S.data.settings.sound) Sound.preload();
  if (DEBUG && /[?&]nosplash=1/.test(location.search)) enter("silent");   // 確かめ用：飛ばす（音は次の操作から）
  else if (!S.data.settings.sound) openSplash();
  else Sound.probeAutoplay(300, function (ok) {
    if (!ok) return openSplash();
    var t0 = Date.now();                            // 曲が読めるまで少しだけ待つ（間に合わなければ合成で始まる）
    (function wait() {
      if (Sound.status().tracks.opening.state !== "loading" || Date.now() - t0 > 1000) enter(); else setTimeout(wait, 30);
    })();
  });

  if (DEBUG) {
    var panel = $("debug-panel");
    panel.hidden = false;
    var items = { two: "2P", three: "3P", dunk: "DUNK", five: "5人", fast: "速攻", cheer: "応援", hc: "HC", boost: "ブースト", balto: "バルト", drop: "落とす", streak: "連続↑", streak0: "連続0", t6: "残り6秒" };
    panel.innerHTML = Object.keys(items).map(function (k) { return "<button data-d='" + k + "'>" + items[k] + "</button>"; }).join("");
    panel.addEventListener("click", function (e) {
      var d = e.target.getAttribute("data-d");
      if (d === "t6") G.debug.time(6000); else if (d) G.debug[d]();
    });
  }
  window.OVPB = { Game: G, Store: S, show: show, actions: actions, match: function () { return match; } };
})();
