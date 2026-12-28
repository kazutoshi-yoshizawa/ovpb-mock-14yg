/* 試合の始まりの演出（2026-12-28。3 作で同じファイル）。
 * 前半：盤面の上に「3」「2」「1」を 1 秒ずつ大きく出し、「GO! VIKES!」と同時に試合が動き出す。
 * 後半：「GO! VIKES!」だけ（待たせない）。
 * 数えているあいだは盤面を触れない（うすい幕が受け止める）。「GO!」は触るじゃまをしない。
 * 1 秒に 1 回のなめらかな出方で、点滅はさせない。見た目は css/style.css の .ko */
(function () {
  "use strict";
  var STEP = 1000, GO_MS = 1100;
  var box = null, timers = [], running = false;
  function clear() { timers.forEach(clearTimeout); timers = []; }
  function later(fn, ms) { timers.push(setTimeout(fn, ms)); }
  function mount(host) {
    if (!box) { box = document.createElement("div"); box.setAttribute("aria-hidden", "true"); }
    if (box.parentNode !== host) host.appendChild(box);
  }
  function put(cls, html) {
    box.innerHTML = "<div class='ko-text " + cls + "'>" + html + "</div>";
  }
  var Kickoff = {
    /** host：試合の画面。o.full：3・2・1 から数える（false なら GO! だけ）、o.sub：GO! の下に出すひとこと、
     *  o.tick(n)：数字が出るたび、o.go()：GO! が出た瞬間（ここで試合を動かす） */
    run: function (host, o) {
      clear(); mount(host); running = true;
      var t = 0;
      function go() {
        running = false;
        box.className = "ko go" + (o.reduce ? " still" : "");
        put("ko-go", "GO!<b>VIKES!</b>" + (o.sub ? "<small>" + o.sub + "</small>" : ""));
        if (o.go) o.go();
        later(function () { box.className = "ko"; box.innerHTML = ""; }, GO_MS);
      }
      if (!o.full) { go(); return; }
      [3, 2, 1].forEach(function (n) {
        later(function () {
          box.className = "ko ko-count" + (o.reduce ? " still" : "");
          put("ko-num", n);
          if (o.tick) o.tick(n);
        }, t);
        t += STEP;
      });
      box.className = "ko ko-count";   // 最初の数字が出るまでのあいだも、触れないように
      later(go, t);
    },
    /** 数えている途中か（まだ試合が動いていない） */
    counting: function () { return running; },
    cancel: function () { clear(); running = false; if (box) { box.className = "ko"; box.innerHTML = ""; } }
  };
  window.Kickoff = Kickoff;
})();
