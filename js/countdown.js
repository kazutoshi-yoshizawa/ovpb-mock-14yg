/* 残り 3 秒の知らせ（2026-12-28 作り直し。3 作で同じファイル）。
 * 1) 盤面のふちの赤い枠：残り時間に合わせて、一周ぶんが少しずつ減っていく（盤面には重ならない）
 * 2) 中抜きの数字：切り替わった瞬間だけ濃く出て、すぐ薄くなる（輪郭線だけなので、下の盤面が見える）
 * どちらもタップは通りぬける。1 秒に 1 回のなめらかな変化で、点滅はさせない。見た目は css/style.css の .cd-box */
(function () {
  "use strict";
  var NS = "http://www.w3.org/2000/svg";
  var box = null, svg, track, bar, num, shown = 0, per = 0, sizeKey = "";
  function el(name, cls) { var e = document.createElementNS(NS, name); e.setAttribute("class", cls); return e; }
  /** host（盤面を囲む要素）の中に、1 回だけ作る。before：この要素の手前に入れる（掛け声などより下にする） */
  function mount(host, before) {
    if (box && box.parentNode === host) return;
    box = document.createElement("div"); box.className = "cd-box"; box.setAttribute("aria-hidden", "true");
    svg = el("svg", "cd-frame"); track = el("rect", "cd-track"); bar = el("rect", "cd-bar");
    svg.appendChild(track); svg.appendChild(bar); box.appendChild(svg);
    num = document.createElement("div"); num.className = "cd-num"; box.appendChild(num);
    if (before && before.parentNode === host) host.insertBefore(box, before); else host.appendChild(box);
    shown = 0; sizeKey = "";
  }
  /** 枠と数字の大きさを、盤面の大きさに合わせる（変わったときだけ） */
  function size(host) {
    var w = box.clientWidth, h = box.clientHeight, key = w + "x" + h;
    if (key === sizeKey || !w || !h) return;
    sizeKey = key;
    var sw = Math.max(5, Math.round(Math.min(w, h) * 0.018)), r = Math.max(0, (parseFloat(getComputedStyle(host).borderTopLeftRadius) || 10) - sw / 2);
    svg.setAttribute("viewBox", "0 0 " + w + " " + h);
    [track, bar].forEach(function (q) {
      q.setAttribute("x", sw / 2); q.setAttribute("y", sw / 2); q.setAttribute("width", w - sw); q.setAttribute("height", h - sw);
      q.setAttribute("rx", r); q.setAttribute("ry", r); q.setAttribute("stroke-width", sw);
    });
    try { per = bar.getTotalLength(); } catch (e) { per = 0; }
    if (!per) per = 2 * (w - sw + h - sw) - 8 * r + 2 * Math.PI * r;
    bar.style.strokeDasharray = per + " " + per;
    var fs = Math.min(h * 0.42, w * 0.62);
    num.style.fontSize = fs + "px"; num.style.setProperty("--cd-sw", Math.max(3, fs * 0.034) + "px");
  }
  var Countdown = {
    /** 毎フレーム呼ぶ。n：出す数字（0 なら消す）、time：残り時間（ms）、total：枠が満タンのときの時間（ms）、dim：時計が止まっている間は薄く */
    update: function (host, n, time, total, dim, before) {
      if (!n) { if (shown && box) { box.className = "cd-box"; shown = 0; } return; }
      mount(host, before); size(host);
      bar.style.strokeDashoffset = per * (1 - Math.max(0, Math.min(1, time / total)));   // 終わりのほうから減っていく
      var cls = "cd-box on" + (dim ? " dim" : "");
      if (box.className !== cls) box.className = cls;
      if (n === shown) return;
      shown = n; num.textContent = n;
      num.classList.remove("pop"); void num.offsetWidth; num.classList.add("pop");     // 出る動きを、数字が変わるたびに 1 回
    },
    hide: function () { if (box) box.className = "cd-box"; shown = 0; }
  };
  window.Countdown = Countdown;
})();
