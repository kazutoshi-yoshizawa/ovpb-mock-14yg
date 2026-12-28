/* 会場版（2026-12-28）：自己ベストの代わりに「今日の記録」を持つ。
 * 保存（localStorage）。公開先のドメインがパズル（ovp_save_v1）と同じになるので、必ず別のキーを使い、パズルの分には触らない */
(function () {
  "use strict";
  var KEY = "ovpb_save_v1";

  /** 今日の記録（会場版・2026-12-28）。top：[{ score, name, no }] 得点の高い順（no＝その日の何人目か）。
   *  timeline：今日の最高記録の試合の進み方（ゲーム内の 1 秒ごとの得点 48 個。ハーフタイムの比較に使う）。日付が変わると新しくなる */
  function newDay(date) { return { date: date, seq: 0, top: [], timeline: null }; }
  function dateKey(now) { now = now || new Date(); function p(n) { return (n < 10 ? "0" : "") + n; } return now.getFullYear() + "-" + p(now.getMonth() + 1) + "-" + p(now.getDate()); }
  var DAY_MAX = 300, NAME_MAX = 10;
  function isObj(v) { return !!v && typeof v === "object" && !Array.isArray(v); }
  function isNum(v) { return typeof v === "number" && isFinite(v); }
  /** 今日の記録は、形がちがうと画面が止まるので、読み込むときに直す */
  function repair(d) {
    var day = isObj(d.day) ? d.day : (d.day = newDay(""));
    if (typeof day.date !== "string") day.date = "";
    if (!isNum(day.seq) || day.seq < 0) day.seq = 0;
    day.top = Array.isArray(day.top) ? day.top.filter(function (t) { return isObj(t) && isNum(t.score); }) : [];
    day.top.forEach(function (t) { if (typeof t.name !== "string") t.name = ""; if (!isNum(t.no)) t.no = 0; });
    day.top.sort(function (a, b) { return b.score - a.score; });
    if (!Array.isArray(day.timeline)) day.timeline = null;
    if (!isObj(d.appear)) d.appear = {};
    return d;
  }

  function defaults() {
    var reduce = false;
    try { reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches; } catch (e) { /* */ }
    return {
      v: 1,
      // soundSet：サウンドを自分で切り替えたことがある印。無い人は既定（ON）として扱う
      settings: { sound: true, soundSet: false, vibrate: true, reduceMotion: reduce, separate: false },
      seenHowto: false,
      day: newDay(""),  // 今日のランキング（自己ベスト・カード・称号は会場版で外した）
      appear: {}        // id -> 出た回数
    };
  }

  function merge(base, saved) {
    Object.keys(saved || {}).forEach(function (k) {
      if (base[k] && typeof base[k] === "object" && !Array.isArray(base[k]) && saved[k] && typeof saved[k] === "object") {
        merge(base[k], saved[k]);
      } else {
        base[k] = saved[k];
      }
    });
    return base;
  }

  var Store = {
    data: null,
    load: function () {
      var d = defaults();
      try {
        var raw = localStorage.getItem(KEY);
        if (raw) d = merge(d, JSON.parse(raw));
      } catch (e) { /* 壊れていたら初期値 */ }
      repair(d);
      if (!d.settings.soundSet) d.settings.sound = true;   // 既定が OFF だった頃の保存データもここで ON になる
      Store.data = d;
      return d;
    },
    /** サウンドの切り替え（本人が選んだ印も残す） */
    setSound: function (on) {
      Store.data.settings.sound = !!on; Store.data.settings.soundSet = true;
      Store.save();
    },
    save: function () {
      try { localStorage.setItem(KEY, JSON.stringify(Store.data)); } catch (e) { /* 容量不足などは無視 */ }
    },
    reset: function () {
      var keep = Store.data ? Store.data.settings : null;
      try { localStorage.removeItem(KEY); } catch (e) { /* */ }
      Store.data = defaults();
      if (keep) Store.data.settings = keep;   // 音などの設定は残す
      Store.save();
    },
    /** 今日の記録。日付が変わっていたら空にして返す（試合日ごとのリセット） */
    day: function (now) {
      var key = dateKey(now), d = Store.data;
      if (d.day.date !== key) { d.day = newDay(key); Store.save(); }
      return d.day;
    },
    /** 今日の最高記録（まだ無ければ 0） */
    dayBest: function (now) { var top = Store.day(now).top; return top.length ? top[0].score : 0; },
    /** 挑戦者の呼び名を整える（前後の空白を取り、長さをそろえる）。空なら「挑戦者 N」 */
    cleanName: function (name, no) {
      name = String(name == null ? "" : name).replace(/\s+/g, " ").trim();
      name = Array.from(name).slice(0, NAME_MAX).join("");
      return name || "挑戦者 " + no;
    },
    /** 今日の記録に 1 件足す。最高記録を更新したら、進み方（timeline）も入れ替える。
     *  返すのは { rank（同点は同じ順位）, total（今日の人数）, entry, prevBest } */
    addScore: function (score, name, timeline, now) {
      var day = Store.day(now), prev = day.top.length ? day.top[0].score : 0;
      day.seq++;
      var e = { score: score, name: Store.cleanName(name, day.seq), no: day.seq };
      day.top.push(e);
      day.top.sort(function (a, b) { return b.score - a.score || a.no - b.no; });
      if (day.top.length > DAY_MAX) day.top.length = DAY_MAX;
      if (score > prev) day.timeline = Array.isArray(timeline) ? timeline.slice() : null;
      Store.save();
      return { rank: day.top.filter(function (t) { return t.score > score; }).length + 1, total: day.top.length, entry: e, prevBest: prev };
    },
    /** 今日の記録だけを消す（設定や、出た回数は残す） */
    resetDay: function (now) { Store.data.day = newDay(dateKey(now)); Store.save(); }
  };
  window.Store = Store;
})();
