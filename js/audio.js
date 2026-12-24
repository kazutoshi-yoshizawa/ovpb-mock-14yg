/* （パズル「つなげて！」の audio.js の写しに、ピンボールの効果音を足したもの）
 * 音：Web Audio でプログラムから鳴らす（BGM の曲だけは音声ファイル）。既定は ON（最初の操作のときに鳴り始める）。
 *
 * BGM：テンポ 104 のヒップホップ／ファンク寄りのビート（オリジナルの短いフレーズだけ）。
 *   太いキック／スネア＋クラップ／刻むハイハット／うねるベース（サブ＋軽い歪み）／ブラスのスタブ／
 *   オルガン／観客のざわめきと歓声／バッシュの「キュッ」／ドリブルの音。
 *   16 小節の曲を A・B・C の 3 パターンで回す。場面（home / game / last10 / fever / half / result）で
 *   中身を変え、切り替えは小節の頭で行う。
 * ふだんは音声ファイルの曲を流す（下の TRACKS）：試合中＝anthem、それ以外の画面＝opening。
 * 合成の BGM は、曲が読み込み中・使えないときの代わり。
 * 予約は AudioContext の時刻で先読みする（setInterval は「次の 0.15 秒ぶんを予約する」きっかけに使うだけ）。
 * 出口：コンプレッサー → やわらかいリミッター（波形の上限 0.89）で音割れを防ぐ。
 */
(function () {
  "use strict";
  /* ---------- BGM の曲（音声ファイル）----------
   * 差し替えるときはここだけ直す。url を "" にすると、その曲は使わず（読み込みもしない）合成の BGM になる。
   * ファイルが無い・読めないときも自動で合成になる（ただしブラウザ自身が開発者用コンソールに 404 を 1 行出す）。
   * end：曲の終わりとして使う位置（秒）／xfade：ループのつなぎ目で、終わりと頭を重ねる長さ（秒）
   *   → end − xfade ごとに頭が鳴る。anthem（41.21 秒・140BPM）は最後まで流してから頭に戻す（2026-12-22 ユーザー指定）：
   *     41.143 秒＝ちょうど 24 小節で、小節の頭に合わせて戻る。曲の残りが 0.07 秒しかないので、重なりは 0.057 秒だけ。
   *     （以前は 16 小節＝27.429 秒で戻していた。17 小節目と 1 小節目が同じ演奏で、つなぎ目が分からない位置）
   * same：つなぎ目の終わりと頭が同じ演奏のとき true（まっすぐなクロスフェードにして、重なりで音が大きくならないようにする）
   * db：曲の音量。出口のコンプレッサーが全体を持ち上げるので、出口で測って 2 曲をそろえた値（上げすぎると効果音が埋もれる） */
  var TRACKS = {
    opening: { url: "assets/audio/opening.m4a", end: 77.0, xfade: 0.25, db: -3 },
    anthem: { url: "assets/audio/anthem.m4a", end: 24 * 240 / 140 + 0.057, xfade: 0.057, db: -13 }
  };
  var LOAD_ORDER = ["opening", "anthem"];                       // 先に使う順
  var PLAY_SCENES = { game: true, last10: true, fever: true };  // 試合中（anthem）。ほかの場面は opening
  var SCENE_LEVEL = { half: 0.5 };                              // 場面ごとの曲の音量（クイズの間は下げる）
  var ROUTE_FADE = 0.5;                                         // 場面が変わるときのフェード（秒）
  var HEAD_FADE = 0.02;                                         // 曲を頭から鳴らすときのフェード（1 拍目を弱めない）

  var BPM = 104, STEP = 60 / BPM / 4, BAR = STEP * 16;
  var LOOKAHEAD = 0.15, TICK_MS = 25;

  function midi(n) { return 440 * Math.pow(2, (n - 69) / 12); }

  /* ---------- 曲の設計図（ぜんぶオリジナル） ---------- */
  var SONG = ["A", "A", "A", "B", "A", "A", "B", "C", "B", "A", "B", "A", "A", "B", "A", "C"];
  var P1 = [38, 38, 34, 36], P2 = [43, 41, 34, 33];             // D D B♭ C ／ G F B♭ A（ベースの根音）
  var ROOTS = P1.concat(P2, P1, P2);
  var QUAL = { m7: [0, 3, 7, 10], maj7: [0, 4, 7, 11], dom7: [0, 4, 7, 10], maj: [0, 4, 7, 12] };
  var Q1 = ["m7", "m7", "maj7", "dom7"], Q2 = ["m7", "maj", "maj7", "dom7"];
  var QUALS = Q1.concat(Q2, Q1, Q2);
  // [何拍目の 16 分, 根音からの半音, 長さ（16 分いくつ）]
  var BASS = {
    A: [[0, 0, 3], [3, 0, 1], [6, 12, 1], [8, 0, 2], [10, 3, 2], [13, 5, 1], [14, 7, 2]],
    B: [[0, 0, 2], [2, 0, 1], [4, 10, 2], [7, 0, 1], [8, 3, 3], [11, 5, 1], [12, 7, 2], [14, 10, 2]],
    C: [[0, 0, 6], [8, -2, 4], [12, -5, 4]],
    calm: [[0, 0, 6], [8, 0, 2], [11, 3, 2], [14, 5, 2]],
    half: [[0, 0, 14]]
  };
  var KICK = { A: [0, 6, 8, 11], B: [0, 3, 8, 10, 14], C: [0, 8] };
  // ブラスの短いフレーズ（B の 4 小節目）：[16 分, 根音+24 からの半音]
  var RIFF = [[8, 7], [9, 10], [10, 12], [12, 10], [14, 7]];
  // 結果画面のファンファーレ（1 小節）
  var FANFARE = [[0, [62, 66, 69], 2], [3, [64, 67, 71], 2], [6, [66, 69, 74], 2], [8, [67, 71, 74, 79], 8]];

  /* ---------- 音の部品（ctx と行き先を持つ「エンジン」） ---------- */
  function Engine(ctx, dest) {
    var E = this;
    E.ctx = ctx;
    E.out = gain(ctx, 1); E.out.connect(dest);
    // ノイズ（2 秒）
    var len = Math.floor(ctx.sampleRate * 2), nb = ctx.createBuffer(1, len, ctx.sampleRate), d = nb.getChannelData(0);
    var seed = 12345;
    for (var i = 0; i < len; i++) { seed = (seed * 1103515245 + 12345) & 0x7fffffff; d[i] = seed / 0x3fffffff - 1; }
    E.noiseBuf = nb;
    // 太鼓まわり
    E.drum = gain(ctx, 0.9); E.drum.connect(E.out);
    E.hatBus = filter(ctx, "highpass", 6500, 0.7); E.hatBus.connect(E.drum);
    E.snareBus = filter(ctx, "bandpass", 1900, 0.7); E.snareBus.connect(E.drum);
    E.clapBus = filter(ctx, "bandpass", 1250, 1.1); E.clapBus.connect(E.drum);
    // ベース：サブ（そのまま）＋のこぎり波（軽い歪み → ローパス）。スマホのスピーカーでも輪郭が聞こえるように
    E.sub = gain(ctx, 0.22); E.sub.connect(E.out);
    var sh = ctx.createWaveShaper(); sh.curve = driveCurve(2.2); E.bassIn = sh;
    var lp = filter(ctx, "lowpass", 1300, 1.4); sh.connect(lp);
    E.bassTop = gain(ctx, 0.55); lp.connect(E.bassTop); E.bassTop.connect(E.out);
    // 和音・ブラス・オルガン
    E.music = gain(ctx, 0.5); E.music.connect(E.out);
    // 観客
    E.crowd = gain(ctx, 1); E.crowd.connect(E.out);
    E.step = 0; E.next = 0; E.scene = "home"; E.pending = null; E.sceneBar = 0; E.amb = null;
  }
  function gain(ctx, v) { var g = ctx.createGain(); g.gain.value = v; return g; }
  function filter(ctx, type, f, q) { var b = ctx.createBiquadFilter(); b.type = type; b.frequency.value = f; b.Q.value = q || 0.7; return b; }
  function driveCurve(k) {
    var n = 1024, c = new Float32Array(n);
    for (var i = 0; i < n; i++) { var x = i / (n - 1) * 2 - 1; c[i] = Math.tanh(k * x) / Math.tanh(k); }
    return c;
  }
  /** 上限つきのやわらかいリミッター（±1 を超えた入力も端の値 0.89 に収まる） */
  function limitCurve() {
    var n = 4096, c = new Float32Array(n);
    for (var i = 0; i < n; i++) {
      var x = i / (n - 1) * 2 - 1, a = Math.abs(x);
      var y = a < 0.6 ? a : 0.6 + 0.35 * Math.tanh((a - 0.6) / 0.35);
      c[i] = x < 0 ? -y : y;
    }
    return c;
  }
  /** 出口：コンプレッサー → リミッター。in に入れて out から出す */
  function buildMaster(ctx, dest, noLimit) {
    var comp = ctx.createDynamicsCompressor();
    comp.threshold.value = -12; comp.knee.value = 8; comp.ratio.value = 8;
    comp.attack.value = 0.004; comp.release.value = 0.18;
    var input = gain(ctx, 1);
    input.connect(comp);
    if (noLimit) { comp.connect(dest); return input; }
    var lim = ctx.createWaveShaper(); lim.curve = limitCurve();
    comp.connect(lim); lim.connect(dest);
    return input;
  }

  var P = Engine.prototype;
  /** 音量の山（0.0001 → v → 0.0001） */
  P.env = function (g, t, a, v, d) {
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(Math.max(0.0002, v), t + a);
    g.gain.exponentialRampToValueAtTime(0.0001, t + a + d);
  };
  P.osc = function (type, f, t, a, v, d, dest, glideTo, glideT) {
    var c = this.ctx, o = c.createOscillator(), g = c.createGain();
    o.type = type; o.frequency.setValueAtTime(f, t);
    if (glideTo) o.frequency.exponentialRampToValueAtTime(glideTo, t + (glideT || d));
    this.env(g, t, a, v, d);
    o.connect(g); g.connect(dest || this.out);
    o.start(t); o.stop(t + a + d + 0.05);
    return o;
  };
  P.noise = function (t, a, v, d, dest, offset) {
    var c = this.ctx, s = c.createBufferSource(), g = c.createGain();
    s.buffer = this.noiseBuf;
    this.env(g, t, a, v, d);
    s.connect(g); g.connect(dest || this.out);
    s.start(t, offset == null ? Math.random() * 1.5 : offset); s.stop(t + a + d + 0.05);
    return g;
  };
  P.bandNoise = function (t, a, v, d, f, q, dest, fTo) {
    var c = this.ctx, b = filter(c, "bandpass", f, q);
    if (fTo) { b.frequency.setValueAtTime(f, t); b.frequency.exponentialRampToValueAtTime(fTo, t + a + d); }
    b.connect(dest || this.out);
    this.noise(t, a, v, d, b);
  };

  /* 太鼓 */
  P.kick = function (t, v) {
    this.osc("sine", 150, t, 0.003, v * 0.5, 0.24, this.drum, 46, 0.11);
    this.osc("triangle", 210, t, 0.002, v * 0.32, 0.06, this.drum, 90, 0.05);     // 中域の「ドッ」（スマホのスピーカー向け）
    this.osc("square", 1400, t, 0.001, v * 0.1, 0.012, this.drum);        // アタックの「カッ」（スマホでも聞こえる）
  };
  P.snare = function (t, v) {
    this.noise(t, 0.002, v, 0.17, this.snareBus);
    this.osc("triangle", 190, t, 0.002, v * 0.45, 0.09, this.drum, 150);
  };
  P.clap = function (t, v) {
    this.noise(t, 0.001, v, 0.018, this.clapBus);
    this.noise(t + 0.011, 0.001, v * 0.9, 0.018, this.clapBus);
    this.noise(t + 0.022, 0.001, v, 0.13, this.clapBus);
  };
  P.hat = function (t, v, open) { this.noise(t, 0.001, v, open ? 0.2 : 0.035, this.hatBus); };
  P.rim = function (t, v) {
    this.osc("triangle", 1750, t, 0.001, v, 0.035, this.drum);
    this.noise(t, 0.001, v * 0.5, 0.03, this.snareBus);
  };
  /** ボールのドリブル（低い「ドン」） */
  P.dribble = function (t, v) {
    this.osc("sine", 120, t, 0.002, v, 0.1, this.drum, 58, 0.08);
    var lp = filter(this.ctx, "lowpass", 500, 0.8); lp.connect(this.drum);
    this.noise(t, 0.001, v * 0.6, 0.05, lp);
  };
  /** バッシュの「キュッ」 */
  P.squeak = function (t, v) {
    this.osc("sine", 2500, t, 0.01, v, 0.07, this.music, 3300, 0.05);
    this.osc("sine", 2530, t + 0.004, 0.01, v * 0.6, 0.06, this.music, 3450, 0.05);
  };
  /* ベース */
  P.bass = function (t, note, len, v, topV) {
    var f = midi(note), d = Math.max(0.08, len * STEP * 0.92);
    this.osc("sine", f, t, 0.004, v, d, this.sub);
    if (topV) {
      var c = this.ctx, o = c.createOscillator(), g = c.createGain();
      o.type = "sawtooth"; o.frequency.setValueAtTime(f * 2 * 0.985, t); o.frequency.exponentialRampToValueAtTime(f * 2, t + 0.04);  // しゃくり上げ
      this.env(g, t, 0.006, topV, d);
      o.connect(g); g.connect(this.bassIn); o.start(t); o.stop(t + d + 0.06);
    }
  };
  /* ブラスのスタブ（和音） */
  P.stab = function (t, notes, len, v, bright) {
    var c = this.ctx, lp = filter(c, "lowpass", bright ? 4200 : 3000, 2), g = c.createGain();
    lp.frequency.setValueAtTime(bright ? 4200 : 3000, t);
    lp.frequency.exponentialRampToValueAtTime(700, t + len * STEP + 0.12);
    this.env(g, t, 0.008, v, len * STEP + 0.1);
    lp.connect(g); g.connect(this.music);
    notes.forEach(function (n) {
      [-7, 7].forEach(function (cents) {
        var o = c.createOscillator(); o.type = "sawtooth";
        o.frequency.value = midi(n); o.detune.value = cents;
        o.connect(lp); o.start(t); o.stop(t + len * STEP + 0.25);
      });
    });
  };
  /* オルガン（やわらかい和音） */
  P.organ = function (t, notes, dur, v) {
    var c = this.ctx, g = c.createGain();
    g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(v, t + 0.08);
    g.gain.setValueAtTime(v, t + dur - 0.15); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    g.connect(this.music);
    notes.forEach(function (n) {
      [[1, "sine", 1], [2, "sine", 0.5], [3, "triangle", 0.18]].forEach(function (h) {
        var o = c.createOscillator(), hg = gain(c, h[2]); o.type = h[1]; o.frequency.value = midi(n) * h[0];
        o.connect(hg); hg.connect(g); o.start(t); o.stop(t + dur + 0.05);
      });
    });
  };
  /* 観客 */
  P.startAmbience = function (t, level) {
    if (this.amb) return;
    var c = this.ctx, s = c.createBufferSource(); s.buffer = this.noiseBuf; s.loop = true;
    var bp = filter(c, "bandpass", 950, 0.6), lp = filter(c, "lowpass", 2600, 0.5), g = gain(c, 0.0001);
    g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(Math.max(0.0002, level), t + 1.2);
    s.connect(bp); bp.connect(lp); lp.connect(g); g.connect(this.crowd);
    s.start(t);
    this.amb = { src: s, g: g };
  };
  P.ambLevel = function (t, level) {
    if (!this.amb) return;
    this.amb.g.gain.setTargetAtTime(Math.max(0.0002, level), t, 0.4);
  };
  P.stopAmbience = function (t) {
    if (!this.amb) return;
    this.amb.g.gain.setTargetAtTime(0.0001, t, 0.08);
    this.amb.src.stop(t + 0.5);
    this.amb = null;
  };
  /** 歓声：たくさんの声を、帯域のちがうノイズの粒で重ねる＋ときどき口笛 */
  P.cheer = function (t, dur, v, dest) {
    dest = dest || this.crowd;
    var n = Math.round(6 + dur * 8);
    for (var i = 0; i < n; i++) {
      var st = t + Math.random() * dur * 0.6, d = 0.35 + Math.random() * dur * 0.5;
      var f = 700 + Math.random() * 1800;
      this.bandNoise(st, 0.12 + Math.random() * 0.2, v * (0.5 + Math.random() * 0.5), d, f, 1.4, dest, f * (0.9 + Math.random() * 0.25));
    }
    for (var w = 0; w < Math.min(3, Math.floor(dur)); w++) {
      var ws = t + 0.2 + Math.random() * dur * 0.6, wf = 1800 + Math.random() * 900;
      this.osc("sine", wf, ws, 0.03, v * 0.25, 0.3, dest, wf * 1.35, 0.25);
    }
  };
  /** 観客の「あー」（下がっていく声） */
  P.aww = function (t, v, dest) {
    dest = dest || this.crowd;
    for (var i = 0; i < 10; i++) {
      var st = t + Math.random() * 0.15, f = 850 + Math.random() * 500;
      this.bandNoise(st, 0.15, v * (0.6 + Math.random() * 0.4), 0.9 + Math.random() * 0.3, f, 3, dest, f * 0.55);
    }
  };
  /** エアホーン */
  P.horn = function (t, dur, v, dest) {
    var c = this.ctx, lp = filter(c, "lowpass", 2400, 1.5), g = c.createGain();
    g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(v, t + 0.03);
    g.gain.setValueAtTime(v, t + dur - 0.1); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    lp.connect(g); g.connect(dest || this.out);
    [233.1, 236, 466.2, 349.2].forEach(function (f, i) {
      var o = c.createOscillator(); o.type = i === 3 ? "square" : "sawtooth";
      o.frequency.setValueAtTime(f * 0.94, t); o.frequency.exponentialRampToValueAtTime(f, t + 0.06);
      o.connect(lp); o.start(t); o.stop(t + dur + 0.05);
    });
  };
  /** 盛り上げのノイズ（だんだん高く） */
  P.riser = function (t, dur, v) { this.bandNoise(t, dur * 0.9, v, 0.1, 400, 2, this.music, 5000); };

  /* ---------- 曲を進める ---------- */
  var AMB = { home: 0, result: 0, game: 0.05, last10: 0.08, fever: 0.13, half: 0.07 };
  P.setScene = function (name) { if (name !== this.scene || this.pending) this.pending = name; };
  P.scheduleUntil = function (tEnd) {
    while (this.next < tEnd) { this.tick(this.next); this.next += STEP; this.step++; }
  };
  P.tick = function (t0) {
    var s = this.step % 16, bar = Math.floor(this.step / 16);
    if (s === 0 && this.pending) {
      this.scene = this.pending; this.pending = null; this.sceneBar = bar;
      this.ambLevel(t0, AMB[this.scene] || 0.0001);
    }
    var sc = this.scene, sb = bar % 16, pat = SONG[sb];
    var tr = sc === "fever" ? 2 : 0;
    var root = ROOTS[sb] + tr, qual = QUAL[QUALS[sb]];
    var t = t0 + (s % 2 ? STEP * 0.09 : 0);                    // 少しはねる（スウィング）
    var chord = qual.slice(1).map(function (i) { return root + 24 + i; }).concat([root + 36]);

    if (sc === "result" && bar === this.sceneBar) {              // 最初の 1 小節はファンファーレ
      var self = this;
      FANFARE.forEach(function (f) { if (f[0] === s) self.stab(t0, f[1].map(function (n) { return n + tr; }), f[2], 0.16, true); });
      if (s === 0) this.kick(t0, 0.7);
      if (s === 8) { this.kick(t0, 0.8); this.clap(t0, 0.4); this.cheer(t0, 2, 0.05); }
      if (s % 2 === 0) this.hat(t0, 0.08);
      return;
    }
    if (sc === "home" || sc === "result") return this.calm(t, t0, s, root, chord);
    if (sc === "half") return this.halfBeat(t, t0, s, root, chord, bar);
    this.full(t, t0, s, bar, sb, pat, root, chord, sc);
  };
  /** 落ち着いた版（タイトル・ホーム・結果） */
  P.calm = function (t, t0, s, root, chord) {
    if (s === 0 || s === 10) this.kick(t0, 0.5);
    if (s === 4 || s === 12) this.rim(t0, 0.22);
    if (s % 2 === 0) this.hat(t, s % 4 === 0 ? 0.1 : 0.06);
    var self = this;
    BASS.calm.forEach(function (b) { if (b[0] === s) self.bass(t, root + b[1], b[2], 0.4, 0.12); });
    if (s === 0) this.organ(t0, chord.slice(0, 3), BAR * 0.95, 0.05);
  };
  /** ハーフタイム：ビートを抜いたゆるい版 */
  P.halfBeat = function (t, t0, s, root, chord, bar) {
    if (s === 12) this.rim(t0, 0.12);
    if (s === 0) { this.bass(t0, root, 14, 0.3, 0.05); this.organ(t0, chord.slice(0, 3), BAR * 0.98, 0.06); }
    if (s === 6 && bar % 4 === 1) this.dribble(t0, 0.25);
    if (s === 8 && bar % 2 === 0) this.cheer(t0, 1.2, 0.025);
  };
  /** 試合中（game・last10・fever） */
  P.full = function (t, t0, s, bar, sb, pat, root, chord, sc) {
    var self = this, last = sc === "last10", fever = sc === "fever";
    // キック・スネア・クラップ
    if (KICK[pat].indexOf(s) >= 0) this.kick(t0, 0.95);
    if (last && (s === 4 || s === 12)) this.kick(t0, 0.6);
    if (s === 4 || s === 12) { this.snare(t0, 0.62); this.clap(t0, fever ? 0.6 : 0.46); }
    if (fever && (s === 7 || s === 15)) this.clap(t, 0.32);
    if (pat === "B" && s === 7) this.snare(t, 0.12);              // 小さい「ゴースト」
    if (pat === "C" && sb === 15 && s >= 12) this.snare(t, 0.15 + (s - 12) * 0.08);   // 最後の小節のフィル
    // ハイハット
    if (last || fever) {
      this.hat(t, s % 4 === 2 ? 0.16 : s % 2 ? 0.07 : 0.11);
      if (last && s >= 14) this.hat(t + STEP / 2, 0.09);          // 32 分の刻み
    } else if (s % 2 === 0) {
      this.hat(t, s % 4 === 2 ? 0.14 : 0.09, pat === "B" && s === 14);
    } else if (s === 15) this.hat(t, 0.05);
    // ドリブル（C の小節）
    if (pat === "C" && [0, 4, 8, 12, 14].indexOf(s) >= 0) this.dribble(t0, s === 14 ? 0.35 : 0.5);
    // ベース
    BASS[pat].forEach(function (b) { if (b[0] === s) self.bass(t, root + b[1], b[2], 0.55, 0.22); });
    // ブラス
    if (pat === "B" && sb % 4 === 3) {
      RIFF.forEach(function (r) { if (r[0] === s) self.stab(t, [root + 24 + r[1]], 1, 0.13, fever); });
    } else if (pat === "C") {
      if (s === 0 || s === 3) this.stab(t, chord, 1, 0.12, fever);
    } else if (s === 14 || ((last || fever) && s === 6)) {
      this.stab(t, chord, 1, 0.11, fever);
    }
    // バッシュ・観客
    if (sb % 4 === 2 && s === 11) this.squeak(t, 0.05);
    if (sb % 8 === 6 && s === 13) this.squeak(t, 0.04);
    if (s === 8 && (sb === 7 || sb === 15)) this.cheer(t0, 1.6, 0.05);
    if (fever && s === 0 && bar % 2 === 0) this.cheer(t0, 2.2, 0.06);
    if (last && s === 0 && bar % 2 === 0) this.riser(t0, BAR * 2, 0.05);
  };

  /* ---------- いま鳴らしている環境 ---------- */
  var ctx = null, master = null, sfxBus = null, bgmBus = null, duckG = null, eng = null, sfx = null;
  var enabled = false, wantLoad = false, bgmOn = false, synthOn = false, timer = null, scene = "home";
  // 曲ごとの状態：state は idle / loading / fetched（読めたが、ほどくのは ctx ができてから）/ ready / none（使えない）、pos は止めた位置（秒）、voice は鳴っているもの
  var tracks = {};
  LOAD_ORDER.forEach(function (k) {
    var c = TRACKS[k];
    tracks[k] = { url: c.url, end: c.end, xfade: c.xfade, same: !!c.same, db: c.db, state: "idle", raw: null, buf: null, bus: null, pos: 0, voice: null };
  });
  var overBus = null, over = null, overNext = 0, overScene = null;

  function ensure() {
    if (ctx) return ctx;
    var AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return null;
    ctx = new AC();
    master = gain(ctx, 0.9);
    var input = buildMaster(ctx, ctx.destination);
    master.connect(input);
    sfxBus = gain(ctx, 0.75); sfxBus.connect(master);
    duckG = gain(ctx, 1); duckG.connect(master);
    bgmBus = gain(ctx, 0.5); bgmBus.connect(duckG);
    eng = new Engine(ctx, bgmBus);
    sfx = new Engine(ctx, sfxBus);
    LOAD_ORDER.forEach(function (k) {
      tracks[k].bus = gain(ctx, Math.pow(10, tracks[k].db / 20)); tracks[k].bus.connect(duckG);
    });
    overBus = gain(ctx, 0); overBus.connect(duckG);
    over = new Engine(ctx, overBus);      // 曲に重ねる歓声など
    return ctx;
  }
  /** 止まっていたら動かす（iPhone は電話などのあと interrupted になる）。操作のハンドラの中で呼ぶと確実 */
  function wake() {
    if (!ctx || ctx.state === "running" || ctx.state === "closed") return;
    try { var p = ctx.resume(); if (p && p.catch) p.catch(function () { /* 次の操作でまた試す */ }); } catch (e) { /* */ }
  }
  function pump() {
    if (!bgmOn || !ctx) return;
    if (synthOn) eng.scheduleUntil(ctx.currentTime + LOOKAHEAD);
    else LOAD_ORDER.forEach(function (k) { if (tracks[k].voice) keepLoop(tracks[k]); });
    if (tracks.anthem.voice) overlay();
  }

  /** いまの場面に合わせて、2 曲と合成のうち 1 つだけを鳴らす。fade は曲のフェードの長さ（秒） */
  function route(fade) {
    if (!ctx) return;
    var want = tracks[PLAY_SCENES[scene] ? "anthem" : "opening"], other = want === tracks.anthem ? tracks.opening : tracks.anthem;
    stopTrack(other, fade);
    if (bgmOn && want.buf) {
      var head = want.pos === 0 && !synthOn;      // 頭から鳴らすときは、すぐ全開で（合成からの切り替えは重ねる）
      stopSynth(fade); startTrack(want, head ? HEAD_FADE : fade);
    }
    // 曲を読み込んでいるあいだは無音で待つ（読み込めたら頭から鳴らす）。合成は、曲が使えないと分かったときだけ
    else { stopTrack(want, fade); if (bgmOn && want.state === "none") startSynth(); else stopSynth(fade); }
  }
  function startSynth() {
    if (synthOn) return;
    synthOn = true;
    // 止めた位置の次の小節の頭から続ける
    eng.step = Math.ceil(eng.step / 16) * 16;
    eng.next = ctx.currentTime + 0.08;
    eng.scene = scene; eng.pending = null; eng.sceneBar = Math.floor(eng.step / 16);
    bgmBus.gain.cancelScheduledValues(ctx.currentTime);
    bgmBus.gain.setValueAtTime(0.0001, ctx.currentTime);
    bgmBus.gain.exponentialRampToValueAtTime(0.5, ctx.currentTime + 0.4);
    eng.startAmbience(ctx.currentTime, AMB[scene] || 0.0001);
    pump();
  }
  function stopSynth(fade) {
    if (!synthOn) return;
    synthOn = false;
    var t = ctx.currentTime;
    eng.scheduleUntil(t + fade);              // 曲へのクロスフェード中も鳴り続けるように、下げきるまでの音を置いておく
    bgmBus.gain.cancelScheduledValues(t);
    bgmBus.gain.setTargetAtTime(0.0001, t, Math.max(0.05, fade / 3));
    eng.stopAmbience(t);
  }

  /* ---------- 曲 ---------- */
  /** 操作の前に AudioContext を作るとブラウザが警告を出すので、まだ無いときは OfflineAudioContext でほどく */
  function decode(ab) {
    return new Promise(function (ok, ng) {      // 古い Safari はコールバック版だけ
      var OAC = window.OfflineAudioContext || window.webkitOfflineAudioContext;
      var p = (ctx || new OAC(2, 1, 48000)).decodeAudioData(ab, ok, ng);
      if (p && p.then) p.then(ok, ng);
    });
  }
  /** 裏で 1 曲ずつ読み込む（サウンドが ON のときだけ。入口の画面のうちから始める）。読み込めるまでは無音。使えないときだけ合成に落とす */
  function loadTracks() {
    if (!wantLoad || LOAD_ORDER.some(function (k) { return tracks[k].state === "loading"; })) return;
    var key = LOAD_ORDER.filter(function (k) { return tracks[k].state === "idle" || (ctx && tracks[k].state === "fetched"); })[0];
    if (!key) return;
    var tr = tracks[key];
    if (!tr.url || !window.fetch || !window.Promise || location.protocol === "file:") { tr.state = "none"; route(ROUTE_FADE); loadTracks(); return; }
    tr.state = "loading";
    var early = false;                          // ctx ができる前にほどこうとしたか（だめでも、できてからもう一度試せる）
    (tr.raw ? Promise.resolve(tr.raw) : fetch(tr.url).then(function (r) {
      if (!r.ok) throw new Error("no track");
      return r.arrayBuffer();
    })).then(function (ab) {
      tr.raw = null; early = !ctx;
      if (early) tr.raw = ab.slice(0);          // ほどくと元のデータは使えなくなるので、写しを取っておく
      return decode(ab);
    }).then(function (buf) {
      tr.raw = null;
      tr.end = Math.min(tr.end, buf.duration);
      tr.buf = buf; tr.state = "ready";
      route(ROUTE_FADE);                        // もうその場面なら、合成からクロスフェード
    }).catch(function () { tr.state = early && tr.raw ? "fetched" : "none"; if (tr.state === "none") route(ROUTE_FADE); }).then(loadTracks);
  }
  // クロスフェードの形（重なっているあいだの大きさが一定になる）
  var FADE_IN = new Float32Array(33), FADE_OUT = new Float32Array(33);
  for (var fc = 0; fc < 33; fc++) { FADE_IN[fc] = Math.sin(fc / 32 * Math.PI / 2); FADE_OUT[fc] = Math.cos(fc / 32 * Math.PI / 2); }
  FADE_OUT[32] = 0;
  var LINE_IN = new Float32Array([0, 1]), LINE_OUT = new Float32Array([1, 0]);   // 同じ演奏どうし（same）を重ねるとき

  /** 曲の 1 周ぶんを予約する：t0 に from 秒の位置から始めて、end で終わる。終わりの xfade 秒は次の 1 周の頭と重なる */
  function addSeg(tr, t0, from, fadeIn) {
    var s = ctx.createBufferSource(), g = gain(ctx, fadeIn ? 0 : 1), tOut = t0 + tr.end - tr.xfade - from;
    s.buffer = tr.buf; s.connect(g); g.connect(tr.voice.g);
    if (fadeIn) g.gain.setValueCurveAtTime(tr.same ? LINE_IN : FADE_IN, t0, tr.xfade);
    g.gain.setValueCurveAtTime(tr.same ? LINE_OUT : FADE_OUT, tOut, tr.xfade);
    s.start(t0, from); s.stop(tOut + tr.xfade + 0.01);
    tr.voice.segs.push({ src: s, t0: t0, from: from, next: tOut });
  }
  /** いつも次の 1 周まで予約しておく（タイマーが遅れても、つなぎ目にすき間ができない） */
  function keepLoop(tr) {
    var sg = tr.voice.segs, t = ctx.currentTime;
    while (sg.length > 1 && sg[0].next + tr.xfade < t) sg.shift();
    var last = sg[sg.length - 1];
    if (t >= last.t0) addSeg(tr, last.next, 0, true);
  }
  /** 曲の今の位置（秒）。重なっているあいだは、新しい 1 周の位置を返す */
  function trackPos(tr) {
    if (!tr.voice) return tr.pos;
    var sg = tr.voice.segs, t = ctx.currentTime, cur = sg[0];
    sg.forEach(function (x) { if (x.t0 <= t) cur = x; });
    return cur.from + Math.max(0, t - cur.t0);
  }
  function startTrack(tr, fade) {
    var level = SCENE_LEVEL[scene] || 1, t = ctx.currentTime + 0.02;
    if (tr.voice) { tr.voice.lv.gain.setTargetAtTime(level, t, 0.15); return; }   // 鳴っている曲はそのまま続ける
    var lv = gain(ctx, level), g = gain(ctx, 0);
    g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(1, t + fade);
    g.connect(lv); lv.connect(tr.bus);
    tr.voice = { g: g, lv: lv, segs: [] };
    addSeg(tr, t, Math.min(tr.pos, tr.end - tr.xfade - 0.01), false);
    keepLoop(tr);
    if (tr === tracks.anthem) {
      overBus.gain.cancelScheduledValues(t); overBus.gain.setTargetAtTime(0.5, t, 0.1);
      over.startAmbience(t, 0.0001); overScene = null;
    }
  }
  function stopTrack(tr, fade) {
    var v = tr.voice;
    if (!v) return;
    tr.pos = trackPos(tr); tr.voice = null;
    var t = ctx.currentTime, now = Math.max(0, Math.min(1, v.g.gain.value));
    v.g.gain.cancelScheduledValues(t); v.g.gain.setValueAtTime(now, t); v.g.gain.linearRampToValueAtTime(0, t + fade);
    v.segs.forEach(function (x) { x.src.stop(t + fade + 0.02); });
    if (tr === tracks.anthem) {
      overBus.gain.cancelScheduledValues(t); overBus.gain.setTargetAtTime(0, t, fade / 3);
      over.stopAmbience(t);
    }
  }
  /**
   * 曲に薄く重ねる盛り上げ。曲とテンポが合わないと濁るので、拍のある音（手拍子・ハイハット）は使わず、
   * 拍のない音だけにする：ブースト中＝歓声、残り 10 秒＝客席のざわめきと、だんだん高くなるノイズ。
   */
  function overlay() {
    var t = ctx.currentTime;
    if (overScene !== scene) {
      overScene = scene; overNext = t;
      over.ambLevel(t, scene === "game" ? 0.0001 : AMB[scene]);
    }
    if (t < overNext) return;
    if (scene === "fever") { over.cheer(t + 0.02, 2.2, 0.06); overNext = t + BAR * 2; }
    else if (scene === "last10") { over.riser(t + 0.02, BAR * 2, 0.05); overNext = t + BAR * 2; }
    else overNext = Infinity;
  }

  /* ---------- 操作の前でも音を出せるか ----------
   * いきなり AudioContext を作ると、出せないブラウザではコンソールに警告が出る。
   * 先に無音の短い音声を再生してみて（断られても警告は出ない）、通ったときだけ AudioContext を作って確かめる。 */
  function silentWav() {
    var n = 800, b = "RIFF" + le(36 + n, 4) + "WAVEfmt " + le(16, 4) + le(1, 2) + le(1, 2) + le(8000, 4) + le(8000, 4) + le(1, 2) + le(8, 2) + "data" + le(n, 4);
    for (var i = 0; i < n; i++) b += "\x80";
    return "data:audio/wav;base64," + btoa(b);
  }
  function le(v, bytes) { var s = ""; while (bytes--) { s += String.fromCharCode(v & 255); v >>= 8; } return s; }
  /** cb(true/false) を 1 回だけ呼ぶ。limit（ミリ秒）までに分からなければ false */
  function probeAutoplay(limit, cb) {
    var done = false, poll = null, tm = setTimeout(function () { finish(false); }, limit);
    function finish(ok) { if (done) return; done = true; clearTimeout(tm); clearInterval(poll); cb(ok); }
    try {
      var a = new Audio(silentWav()), p = a.play();
      if (!p || !p.then) return finish(false);
      p.then(function () {
        if (done) return;
        if (!ensure()) return finish(false);
        wake();
        poll = setInterval(function () { if (ctx.state === "running") finish(true); }, 10);
      }, function () { finish(false); });
    } catch (e) { finish(false); }
  }

  var Sound = {
    get enabled() { return enabled; },
    BPM: BPM,
    setEnabled: function (on) {
      enabled = wantLoad = !!on;
      if (enabled) {
        if (!ensure()) return;
        wake();
        master.gain.value = 0.9;
        loadTracks();
      } else if (ctx) {
        Sound.stopBgm();
        master.gain.value = 0;
        if (ctx.state === "running") ctx.suspend();     // オフのときは処理もしない
      }
    },
    /** 曲を先に読んでおく（まだ鳴らさない。操作の前でもよい） */
    preload: function () { wantLoad = true; loadTracks(); },
    probeAutoplay: probeAutoplay,
    /** 画面にふれたときに呼ぶ（ブラウザの自動再生制限を外す） */
    unlock: function () { if (enabled) wake(); },
    startBgm: function () {
      if (!enabled || !ensure() || bgmOn) return;
      wake();
      bgmOn = true;
      route(0.2);
      timer = setInterval(pump, TICK_MS);
    },
    /** 止める（一時停止・画面を離れたとき・オフ）。曲は位置を覚えていて、次の startBgm で続きから鳴る */
    stopBgm: function () {
      if (!bgmOn) return;
      bgmOn = false; clearInterval(timer); timer = null;
      route(0.12);
    },
    /** 場面：home / game / last10 / fever / half / result。合成どうしは小節の頭で、曲との行き来は短いクロスフェードで切り替わる */
    scene: function (name) {
      if (name === scene) return;
      scene = name;
      if (synthOn) eng.setScene(name);
      route(ROUTE_FADE);
    },
    /** 前半・後半の開始：試合中の曲（anthem）を頭に戻す。opening は続きのまま */
    newHalf: function () { stopTrack(tracks.anthem, 0.12); tracks.anthem.pos = 0; },
    get currentScene() { return scene; },
    /** 確かめ用：いまの状態。playing は anthem / opening / synth（合成）/ none。sounding は今重なって鳴っている音源の数 */
    status: function () {
      var ts = {}, playing = synthOn ? "synth" : "none";
      LOAD_ORDER.forEach(function (k) {
        var tr = tracks[k], t = ctx ? ctx.currentTime : 0;
        if (tr.voice) playing = k;
        ts[k] = { state: tr.state, pos: ctx ? Math.round(trackPos(tr) * 100) / 100 : 0,
          sounding: tr.voice ? tr.voice.segs.filter(function (x) { return x.t0 <= t && t < x.next + tr.xfade; }).length : 0 };
      });
      return { ctx: ctx ? ctx.state : "none", bgmOn: bgmOn, playing: playing, tracks: ts,
        step: eng ? eng.step : 0, scene: scene, timer: !!timer };
    },
    setFever: function (on) { /* 互換用：場面は game.js が scene() で伝える */ },
    /** BGM を一瞬下げる（大きな効果音を聞かせる） */
    duck: function (amount, dur) {
      if (!enabled || !ctx) return;
      var t = ctx.currentTime;
      duckG.gain.cancelScheduledValues(t);
      duckG.gain.setTargetAtTime(amount, t, 0.03);
      duckG.gain.setTargetAtTime(1, t + dur, 0.25);
    },
    play: function (name, arg) {
      if (!enabled || !ensure()) return;
      var t = ctx.currentTime + 0.01, E = sfx, o = sfx.out;
      switch (name) {
        case "great":
          E.stab(t, [74, 78, 81], 1, 0.22, true); E.stab(t + 0.12, [79, 83, 86], 3, 0.24, true);
          E.cheer(t + 0.05, 1.4 * (arg || 1), 0.14, o); break;
        case "amazing":
          Sound.duck(0.45, 1.2);
          E.horn(t, 0.55, 0.16, o); E.horn(t + 0.62, 0.7, 0.16, o);
          E.cheer(t + 0.05, 1.6 * (arg || 1), 0.16, o); break;
        case "swish": E.bandNoise(t, 0.02, 0.3, 0.35, 2500, 0.5); E.osc("sine", 600, t, 0.01, 0.15, 0.3, o, 1400); break;
        case "dunk": // ダンク：ゴールが揺れる衝撃
          Sound.duck(0.5, 0.9);
          E.osc("sine", 110, t, 0.003, 0.6, 0.55, o, 38); E.bandNoise(t, 0.003, 0.45, 0.5, 260, 0.7);
          E.osc("triangle", 523, t + 0.02, 0.002, 0.12, 0.5); E.osc("triangle", 1231, t + 0.02, 0.002, 0.08, 0.4);   // リングの金属音
          E.cheer(t + 0.1, 1.5, 0.12, o); break;
        case "fever":
          [60, 64, 67, 72, 76, 79, 84].forEach(function (m, i) { E.osc("triangle", midi(m), t + i * 0.05, 0.005, 0.18, 0.3); });
          E.horn(t + 0.35, 0.6, 0.14, o); E.cheer(t + 0.2, 2, 0.14, o);
          break;
        /* ---------- ピンボールの音 ---------- */
        case "flipper": E.osc("square", 190, t, 0.002, 0.05, 0.03, o, 120); E.bandNoise(t, 0.001, 0.08, 0.03, 1800, 0.8); break;
        case "bat": E.osc("triangle", 260, t, 0.002, 0.16, 0.07, o, 130); break;                                  // フリッパーに当たった
        case "wall": E.osc("sine", 170, t, 0.002, 0.05 + 0.1 * (arg || 0), 0.06, o, 90); break;
        case "rimtap": E.osc("triangle", 523, t, 0.002, 0.07, 0.16); E.osc("triangle", 1231, t, 0.002, 0.03, 0.12); break;
        case "post": { // 選手ポスト：ドリブルの「ドン」＋パス回しで上がっていく音
          var pn = Math.min(arg || 1, 11), pm = 67 + [0, 2, 4, 7, 9, 12, 14, 16, 19, 21, 24][pn - 1];
          E.osc("sine", 150, t, 0.002, 0.3, 0.09, o, 62);
          E.osc("triangle", midi(pm), t, 0.003, 0.17, 0.13); E.osc("sine", midi(pm + 12), t + 0.01, 0.003, 0.05, 0.1);
          break;
        }
        case "target": E.osc("square", midi(74 + 2 * (arg || 1)), t, 0.002, 0.07, 0.06); E.osc("triangle", midi(81 + 2 * (arg || 1)), t + 0.04, 0.003, 0.13, 0.14); break;
        case "lane": [76, 80, 83].slice(0, Math.max(1, arg || 3)).forEach(function (n, i) { E.osc("triangle", midi(n), t + i * 0.05, 0.004, 0.14, 0.16); }); break;
        case "launch": E.osc("sine", 180, t, 0.004, 0.22, 0.22, o, 620); E.bandNoise(t, 0.01, 0.14, 0.25, 900, 0.7, null, 3200); break;
        case "riserup": E.bandNoise(t, 0.3, 0.16, 0.12, 500, 1.2, null, 4000); break;
        case "score": E.stab(t, [74, 78, 81], 1, 0.2, true); E.stab(t + 0.11, [79, 83, 86], 2, 0.2, true); E.bandNoise(t, 0.02, 0.2, 0.3, 2500, 0.5); E.cheer(t + 0.05, 1, 0.1, o); break;
        case "allfive": [72, 76, 79, 83, 88].forEach(function (n, i) { E.osc("triangle", midi(n), t + i * 0.055, 0.004, 0.19, 0.24); }); E.cheer(t + 0.1, 1.1, 0.11, o); break;
        case "fastbreak":
          Sound.duck(0.5, 0.9);
          E.osc("sine", 2300, t, 0.01, 0.16, 0.14); E.osc("sine", 2360, t, 0.01, 0.1, 0.14);
          [74, 78, 81, 86].forEach(function (n, i) { E.stab(t + 0.16 + i * 0.09, [n, n + 4], 1, 0.16, true); }); E.cheer(t + 0.2, 1.8, 0.13, o);
          break;
        case "balto": E.osc("sine", 110, t, 0.003, 0.4, 0.2, o, 55); [67, 74, 79].forEach(function (n, i) { E.osc("square", midi(n), t + 0.06 + i * 0.06, 0.004, 0.07, 0.12); }); E.cheer(t + 0.1, 0.8, 0.09, o); break;
        case "streakup": { // 連続の段階が上がった（2：光／3：炎／4：虹）。上がるほど高く、長い
          var sn = [[69, 74, 78], [74, 78, 81, 86], [78, 81, 86, 90, 93, 98]][Math.max(0, Math.min(2, (arg || 2) - 2))];
          sn.forEach(function (n, i) { E.osc("triangle", midi(n), t + i * 0.06, 0.004, 0.15, 0.2); });
          if (arg >= 3) E.bandNoise(t, 0.12, 0.16, 0.3, 420, 0.8, null, 2600);                                       // ボッと燃える
          if (arg >= 4) sn.slice(-3).forEach(function (n, i) { E.osc("sine", midi(n + 12), t + 0.34 + i * 0.07, 0.004, 0.06, 0.35); });
          break;
        }
        case "streakend": E.bandNoise(t, 0.02, 0.09, 0.4, 1800, 0.7, null, 260); break;                              // しゅっと消える
        case "drop": E.osc("sine", 300, t, 0.005, 0.12, 0.25, o, 110); break;
        case "turnover": E.osc("sine", 330, t, 0.005, 0.16, 0.4, o, 105); E.aww(t + 0.1, 0.1, o); break;
        case "retry": E.osc("triangle", midi(72), t, 0.004, 0.14, 0.1); E.osc("triangle", midi(79), t + 0.1, 0.004, 0.14, 0.18); break;
        case "squeak": E.squeak(t, 0.2); break;
        case "mvpswap": E.osc("triangle", midi(86), t, 0.003, 0.07, 0.07); E.osc("triangle", midi(91), t + 0.06, 0.003, 0.07, 0.1); break;
        case "buzzer": E.osc("sawtooth", 180, t, 0.01, 0.22, 1.0); E.osc("square", 184, t, 0.01, 0.1, 1.0); break;
        case "whistle": E.osc("sine", 2300, t, 0.01, 0.2, 0.35); E.osc("sine", 2350, t + 0.05, 0.01, 0.1, 0.3); break;
        case "correct":
          Sound.duck(0.4, 1.6);
          [72, 76, 79, 84, 88].forEach(function (m, i) { E.osc("triangle", midi(m), t + i * 0.06, 0.005, 0.22, 0.3); });
          E.horn(t + 0.3, 0.7, 0.15, o); E.cheer(t + 0.15, 2.4, 0.17, o);
          break;
        case "wrong":
          Sound.duck(0.5, 1.2);
          E.osc("sawtooth", 196, t, 0.01, 0.13, 0.45); E.osc("square", 200, t, 0.01, 0.06, 0.45);
          E.aww(t + 0.25, 0.16, o);
          break;
        case "rim": // リングにはじかれる
          E.osc("triangle", 523, t, 0.002, 0.18, 0.45); E.osc("triangle", 1231, t, 0.002, 0.1, 0.35); E.osc("sine", 2050, t, 0.002, 0.05, 0.25);
          break;
        case "countdown": { // 残り 3 秒からの「ピッ」（1 だけ少し高く）
          var cf = arg === 1 ? 1397 : 1047;
          E.osc("sine", cf, t, 0.004, 0.34, arg === 1 ? 0.2 : 0.1); E.osc("triangle", cf * 2, t, 0.003, 0.09, 0.06);
          break;
        }
        case "hcpick": E.osc("triangle", midi(88), t, 0.003, 0.13, 0.12); E.osc("sine", midi(95), t + 0.05, 0.003, 0.12, 0.22); break;   // HC のコマを通った
        case "hccall": { // HC の作戦の段階が上がった（1〜3）：ホイッスル → 歓声
          var hl = arg || 1;
          Sound.duck(0.45, 0.8 + hl * 0.5);
          E.osc("sine", 2300, t, 0.01, 0.2, 0.16); E.osc("sine", 2360, t, 0.01, 0.12, 0.16);
          E.osc("sine", 2300, t + 0.22, 0.01, 0.2, 0.4); E.osc("sine", 2360, t + 0.22, 0.01, 0.12, 0.4);
          E.stab(t + 0.5, [74, 78, 81], 1, 0.2, true); E.stab(t + 0.64, [79, 83, 86], 3, 0.22, true);
          if (hl === 3) { E.horn(t + 0.9, 0.9, 0.15, o); E.stab(t + 0.95, [81, 86, 90], 4, 0.2, true); }
          E.cheer(t + 0.35, 0.9 + hl * 0.8, 0.13 + hl * 0.01, o);
          break;
        }
        case "bestcue": // 自己ベストに近づいた合図（1：50%、2：80%、3：95%）
          [67, 71, 74, 79].slice(0, 1 + (arg || 1)).forEach(function (m, i) { E.osc("triangle", midi(m), t + i * 0.07, 0.005, 0.15, 0.18); });
          if (arg === 3) {   // 心拍のような低い音と、少しずつ高まるざわめき
            for (var hb = 0; hb < 4; hb++) {
              E.osc("sine", 78, t + 0.35 + hb * 0.86, 0.01, 0.26, 0.16, o, 52);
              E.osc("sine", 70, t + 0.6 + hb * 0.86, 0.01, 0.18, 0.16, o, 48);
            }
            E.cheer(t + 0.3, 3, 0.05, o);
          }
          break;
        case "bestplus": E.osc("triangle", midi(83), t, 0.004, 0.14, 0.1); E.osc("triangle", midi(88), t + 0.08, 0.004, 0.14, 0.2); break;
        case "newrecord": // 試合中に自己ベストを超えた瞬間
          Sound.duck(0.4, 1.6);
          [67, 72, 76, 79, 84, 88].forEach(function (m, i) { E.osc("triangle", midi(m), t + i * 0.06, 0.005, 0.2, 0.32); });
          E.horn(t + 0.1, 0.4, 0.16, o); E.horn(t + 0.56, 0.9, 0.16, o);
          E.cheer(t + 0.05, 2.6, 0.17, o);
          break;
        case "count": E.osc("sine", midi(84 + (arg || 0) % 5), t, 0.002, 0.06, 0.04); break;
        case "coin": E.osc("square", midi(88), t, 0.003, 0.08, 0.08); E.osc("square", midi(95), t + 0.07, 0.003, 0.08, 0.2); break;
        case "flip": E.bandNoise(t, 0.01, 0.12, 0.15, 3000, 0.7, null, 1200); break;
        case "card": [72, 76, 79, 84].forEach(function (m, i) { E.osc("sine", midi(m), t + i * 0.08, 0.005, 0.22, 0.3); }); break;
        case "tap": E.osc("sine", midi(79), t, 0.003, 0.14, 0.06); break;
        case "record": [67, 72, 76, 79, 84, 88].forEach(function (m, i) { E.osc("triangle", midi(m), t + i * 0.1, 0.005, 0.22, 0.4); }); E.cheer(t + 0.3, 2, 0.12, o); break;
      }
    },

    /**
     * 確かめ用：BGM をオフラインで書き出す（実際の出口と同じ組み立て）。
     * plan：[{ bar: 0, scene: "game" }, { bar: 4, scene: "fever" }, …]、bars：小節数。
     * 戻り値：Promise<AudioBuffer>
     */
    renderOffline: function (plan, bars, opts) {
      opts = opts || {};
      var OAC = window.OfflineAudioContext || window.webkitOfflineAudioContext;
      var sr = 44100, len = Math.ceil((bars * BAR + 0.6) * sr);
      var oc = new OAC(1, len, sr);
      var m = gain(oc, 0.9); m.connect(buildMaster(oc, oc.destination, opts.noLimit));
      var bus = gain(oc, 0.5); bus.connect(m);
      var e = new Engine(oc, bus);
      e.scene = plan[0].scene; e.step = (opts.startBar || 0) * 16; e.sceneBar = opts.startBar || 0; e.next = 0.05;
      e.startAmbience(0.05, AMB[e.scene] || 0.0001);
      for (var b = 0; b < bars; b++) {
        plan.forEach(function (p) { if (p.bar === b && b > 0) e.setScene(p.scene); });
        e.scheduleUntil(0.05 + (b + 1) * BAR - STEP / 2);   // 小節の境目は次の回で（場面の切り替えを小節の頭に合わせる）
      }
      e.scheduleUntil(0.05 + bars * BAR);
      return oc.startRendering();
    }
  };
  window.Sound = Sound;
})();
